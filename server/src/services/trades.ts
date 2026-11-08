// Trades between friends. Each player builds their side of the offer (coins and spare items).
// Any change to either side bumps the trade's version and clears BOTH confirmations, and a
// confirm has to name the version the player looked at. When the second player confirms, the
// whole swap happens in that same transaction: both sides are checked again, then coins and
// items move both ways at once. Nothing is held while a trade is open, so a trade can't lock
// anything up; if someone spent what they offered, the swap is refused and nothing moves.
import type { ConfirmTradeInput, TradeDTO, TradeOfferInput, TradeResponse, TradeSideDTO, TradesDTO } from '@kk/shared';
import { Prisma, prisma, type Db, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { addItem, inUseCounts, removeItem, requireAvailable } from './inventory.ts';
import { credit, debit } from './wallet.ts';

const RECENT_SIZE = 20;

const withDetails = {
  userA: { select: { displayName: true } },
  userB: { select: { displayName: true } },
  items: { orderBy: { itemId: 'asc' } },
} as const;

type TradeRow = NonNullable<Awaited<ReturnType<typeof findTrade>>>;

function findTrade(db: Db, id: string) {
  return db.trade.findUnique({ where: { id }, include: withDetails });
}

/** The key that stops two friends having more than one open trade. */
const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

const isA = (t: { userAId: string }, me: string) => t.userAId === me;

function side(t: TradeRow, userId: string): TradeSideDTO {
  const a = isA(t, userId);
  return {
    userId,
    displayName: a ? t.userA.displayName : t.userB.displayName,
    coins: a ? t.aCoins : t.bCoins,
    items: t.items.filter((i) => i.ownerId === userId).map(({ itemId, quantity }) => ({ itemId, quantity })),
    confirmed: a ? t.aConfirmed : t.bConfirmed,
  };
}

function toDTO(t: TradeRow, me: string): TradeDTO {
  const themId = isA(t, me) ? t.userBId : t.userAId;
  const mine = side(t, me);
  const theirs = side(t, themId);
  return {
    id: t.id,
    status: t.status as TradeDTO['status'],
    version: t.version,
    me: mine,
    them: theirs,
    waitingOnYou: t.status === 'open' && !mine.confirmed && (theirs.confirmed || t.changedById === themId),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    closedAt: t.closedAt?.toISOString() ?? null,
  };
}

async function balance(db: Db, me: string) {
  return (await db.user.findUniqueOrThrow({ where: { id: me }, select: { coins: true } })).coins;
}

async function requireFriend(db: Db, me: string, otherId: string) {
  if (otherId === me) throw badRequest("You can't trade with yourself.", 'self_trade');
  const [userAId, userBId] = me < otherId ? [me, otherId] : [otherId, me];
  const row = await db.friendship.findUnique({ where: { userAId_userBId: { userAId, userBId } } });
  if (!row?.acceptedAt) throw badRequest('You can only trade with your friends.', 'not_friends');
}

/** A trade you're part of, or a 404. */
async function requireTrade(db: Db, me: string, tradeId: string) {
  const trade = await findTrade(db, tradeId);
  if (!trade || (trade.userAId !== me && trade.userBId !== me)) throw notFound("That trade isn't here anymore.", 'trade_not_found');
  return trade;
}

const closedError = (t: { status: string }) =>
  conflict(t.status === 'done' ? 'That trade already happened.' : 'That trade was called off.', 'trade_closed');

export async function listTrades(me: string): Promise<TradesDTO> {
  const { tradeMaxCoins, tradeMaxItemKinds, tradeMaxQuantity } = getGameData().social;
  const mine = { OR: [{ userAId: me }, { userBId: me }] };
  const [open, recent] = await Promise.all([
    prisma.trade.findMany({ where: { ...mine, status: 'open' }, include: withDetails, orderBy: { updatedAt: 'desc' } }),
    prisma.trade.findMany({
      where: { ...mine, status: { not: 'open' } },
      include: withDetails,
      orderBy: { closedAt: 'desc' },
      take: RECENT_SIZE,
    }),
  ]);
  const openDTOs = open.map((t) => toDTO(t, me));
  return {
    open: openDTOs,
    recent: recent.map((t) => toDTO(t, me)),
    waitingOnYou: openDTOs.filter((t) => t.waitingOnYou).length,
    maxCoins: tradeMaxCoins,
    maxItemKinds: tradeMaxItemKinds,
    maxQuantity: tradeMaxQuantity,
  };
}

export async function getTrade(me: string, tradeId: string): Promise<TradeDTO> {
  return toDTO(await requireTrade(prisma, me, tradeId), me);
}

/** Opens a trade with a friend, or returns the one you already have open with them. */
export async function startTrade(me: string, otherId: string): Promise<TradeDTO> {
  await requireFriend(prisma, me, otherId);
  const openKey = pairKey(me, otherId);
  const existing = await prisma.trade.findUnique({ where: { openKey }, include: withDetails });
  if (existing) return toDTO(existing, me);
  const now = clock.now();
  try {
    const created = await prisma.trade.create({
      data: { userAId: me, userBId: otherId, openKey, changedById: me, createdAt: now, updatedAt: now },
      include: withDetails,
    });
    return toDTO(created, me);
  } catch (err) {
    // They opened one at the same moment: use theirs.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const theirs = await prisma.trade.findUnique({ where: { openKey }, include: withDetails });
      if (theirs) return toDTO(theirs, me);
    }
    throw err;
  }
}

/** Replaces your whole side of the offer. Both confirmations are cleared. */
export async function setTradeOffer(me: string, tradeId: string, input: TradeOfferInput): Promise<TradeDTO> {
  const { social, itemsById, config } = getGameData();
  if (input.coins > social.tradeMaxCoins) {
    throw badRequest(`You can offer at most ${social.tradeMaxCoins} ${config.currency.plural} in a trade.`, 'trade_too_big');
  }
  if (input.items.length > social.tradeMaxItemKinds) {
    throw badRequest(`You can offer at most ${social.tradeMaxItemKinds} different items in a trade.`, 'trade_too_big');
  }
  for (const { itemId, quantity } of input.items) {
    if (!itemsById.has(itemId)) throw notFound("That item doesn't exist.", 'item_not_found');
    if (quantity > social.tradeMaxQuantity) {
      throw badRequest(`You can offer at most ${social.tradeMaxQuantity} of one item.`, 'trade_too_big');
    }
  }

  const trade = await requireTrade(prisma, me, tradeId);
  if (trade.status !== 'open') throw closedError(trade);
  await requireFriend(prisma, me, isA(trade, me) ? trade.userBId : trade.userAId);
  // Friendly early check; the real one happens when the trade goes through.
  if (input.coins > (await balance(prisma, me))) {
    throw badRequest(`You don't have that many ${config.currency.plural}.`, 'insufficient_funds');
  }
  await requireAvailable(prisma, me, new Map(input.items.map((i) => [i.itemId, i.quantity])));

  return prisma.$transaction(async (tx) => {
    const a = isA(trade, me);
    const { count } = await tx.trade.updateMany({
      where: { id: tradeId, status: 'open' },
      data: {
        version: { increment: 1 },
        aConfirmed: false,
        bConfirmed: false,
        changedById: me,
        updatedAt: clock.now(),
        ...(a ? { aCoins: input.coins } : { bCoins: input.coins }),
      },
    });
    if (count === 0) throw closedError(await requireTrade(tx, me, tradeId));
    await tx.tradeItem.deleteMany({ where: { tradeId, ownerId: me } });
    if (input.items.length) {
      await tx.tradeItem.createMany({ data: input.items.map((i) => ({ tradeId, ownerId: me, ...i })) });
    }
    return toDTO(await requireTrade(tx, me, tradeId), me);
  });
}

/**
 * Says yes to the trade exactly as it stood at `version`. If the other player already said yes,
 * the swap happens now.
 */
export async function confirmTrade(me: string, tradeId: string, { version }: ConfirmTradeInput): Promise<TradeResponse> {
  return prisma.$transaction(async (tx) => {
    const before = await requireTrade(tx, me, tradeId);
    if (before.status !== 'open') throw closedError(before);
    const empty = before.aCoins === 0 && before.bCoins === 0 && before.items.length === 0;
    if (empty) throw badRequest('Put something in the trade first.', 'empty_trade');

    const a = isA(before, me);
    // Writing first takes the database write lock, so nothing can change between here and the swap.
    const { count } = await tx.trade.updateMany({
      where: { id: tradeId, status: 'open', version },
      data: a ? { aConfirmed: true } : { bConfirmed: true },
    });
    if (count === 0) {
      const now = await requireTrade(tx, me, tradeId);
      if (now.status !== 'open') throw closedError(now);
      throw conflict('The trade changed. Take another look before you say yes!', 'trade_changed');
    }

    const trade = await requireTrade(tx, me, tradeId);
    if (trade.aConfirmed && trade.bConfirmed) await swap(tx, me, trade);
    return { trade: toDTO(await requireTrade(tx, me, tradeId), me), coins: await balance(tx, me) };
  });
}

/** Moves both sides of a fully confirmed trade. Runs inside confirmTrade's transaction. */
async function swap(tx: Tx, me: string, trade: TradeRow) {
  const { itemsById, config } = getGameData();
  await requireFriend(tx, trade.userAId, trade.userBId);

  const sides = [
    { from: trade.userAId, to: trade.userBId, name: trade.userA.displayName, coins: trade.aCoins },
    { from: trade.userBId, to: trade.userAId, name: trade.userB.displayName, coins: trade.bCoins },
  ];
  // Check everything before moving anything, so the error names who is short.
  for (const s of sides) {
    const who = s.from === me ? 'You' : s.name;
    const has = s.from === me ? "don't have" : "doesn't have";
    if (s.coins > (await balance(tx, s.from))) {
      throw conflict(`${who} ${has} enough ${config.currency.plural} for this trade anymore.`, 'trade_short');
    }
    const lines = trade.items.filter((i) => i.ownerId === s.from);
    if (!lines.length) continue;
    const inUse = await inUseCounts(tx, s.from);
    const owned = await tx.inventoryItem.findMany({ where: { userId: s.from, itemId: { in: lines.map((l) => l.itemId) } } });
    const ownedById = new Map(owned.map((o) => [o.itemId, o.quantity]));
    for (const line of lines) {
      const spare = (ownedById.get(line.itemId) ?? 0) - (inUse.get(line.itemId) ?? 0);
      if (spare < line.quantity) {
        const item = itemsById.get(line.itemId)?.name ?? line.itemId;
        throw conflict(`${who} ${has} ${line.quantity > 1 ? `${line.quantity} spare ${item}` : `a spare ${item}`} anymore.`, 'trade_short');
      }
    }
  }

  for (const s of sides) {
    if (s.coins > 0) {
      await debit(tx, s.from, s.coins, 'trade:give', trade.id);
      await credit(tx, s.to, s.coins, 'trade:get', trade.id);
    }
    for (const line of trade.items.filter((i) => i.ownerId === s.from)) {
      await removeItem(tx, s.from, line.itemId, line.quantity);
      await addItem(tx, s.to, line.itemId, line.quantity);
    }
  }
  const now = clock.now();
  await tx.trade.update({ where: { id: trade.id }, data: { status: 'done', openKey: null, closedAt: now, updatedAt: now } });
}

/** Calls off an open trade. Either player can; calling off a closed one just shows it. */
export async function cancelTrade(me: string, tradeId: string): Promise<TradeDTO> {
  await requireTrade(prisma, me, tradeId);
  const now = clock.now();
  await prisma.trade.updateMany({
    where: { id: tradeId, status: 'open' },
    data: { status: 'cancelled', openKey: null, closedAt: now, updatedAt: now, changedById: me },
  });
  return getTrade(me, tradeId);
}

/** Unfriending calls off any open trade between the two. */
export async function cancelTradesBetween(db: Db, a: string, b: string) {
  const now = clock.now();
  await db.trade.updateMany({
    where: { openKey: pairKey(a, b) },
    data: { status: 'cancelled', openKey: null, closedAt: now, updatedAt: now },
  });
}
