// Gifts between friends: wrap up some coins and/or an item with a note. Sending takes everything
// out of your account in the same transaction that creates the gift, and opening puts it into
// theirs in the same transaction that marks it opened, so nothing can be lost or copied.
import type { GiftDTO, GiftsDTO, GiftResponse, SendGiftInput } from '@kk/shared';
import { prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { findTextProblem } from '../lib/textFilter.ts';
import { addItem, removeItem, requireAvailable } from './inventory.ts';
import { credit, debit } from './wallet.ts';

/** DailyCounter key: gifts sent today. */
export const GIFTS_SENT_KEY = 'gift:sent';

const LIST_SIZE = 50;
const withNames = { sender: { select: { displayName: true } }, recipient: { select: { displayName: true } } } as const;

type GiftRow = NonNullable<Awaited<ReturnType<typeof findGift>>>;

function findGift(db: Db, id: string) {
  return db.gift.findUnique({ where: { id }, include: withNames });
}

function toDTO(g: GiftRow, direction: GiftDTO['direction']): GiftDTO {
  // A wrapped gift you received stays a surprise until you open it.
  const hidden = direction === 'received' && !g.openedAt;
  return {
    id: g.id,
    direction,
    from: g.sender.displayName,
    to: g.recipient.displayName,
    coins: hidden ? 0 : g.coins,
    itemId: hidden ? null : g.itemId,
    quantity: hidden ? 0 : g.quantity,
    note: g.note,
    opened: !!g.openedAt,
    createdAt: g.createdAt.toISOString(),
  };
}

const today = () => dayKey(clock.now(), getGameData().config.dailyResetTimezone);

export async function listGifts(me: string): Promise<GiftsDTO> {
  const { giftsPerDay, giftMaxCoins, giftMaxQuantity } = getGameData().social;
  const [wrapped, opened, sent, counter] = await Promise.all([
    // Wrapped ones are fetched separately so a pile of old opened gifts can't hide a new one.
    prisma.gift.findMany({ where: { recipientId: me, openedAt: null }, include: withNames, orderBy: { createdAt: 'desc' } }),
    prisma.gift.findMany({
      where: { recipientId: me, openedAt: { not: null } },
      include: withNames,
      orderBy: { createdAt: 'desc' },
      take: LIST_SIZE,
    }),
    prisma.gift.findMany({ where: { senderId: me }, include: withNames, orderBy: { createdAt: 'desc' }, take: LIST_SIZE }),
    prisma.dailyCounter.findUnique({ where: { userId_dayKey_key: { userId: me, dayKey: today(), key: GIFTS_SENT_KEY } } }),
  ]);
  const received = [...wrapped, ...opened];
  const unopened = wrapped.length;
  const gifts = [...received.map((g) => toDTO(g, 'received')), ...sent.map((g) => toDTO(g, 'sent'))];
  gifts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    gifts,
    unopened,
    sendsLeftToday: Math.max(0, giftsPerDay - (counter?.amount ?? 0)),
    maxCoins: giftMaxCoins,
    maxQuantity: giftMaxQuantity,
  };
}

async function requireFriend(db: Db, me: string, otherId: string) {
  if (otherId === me) throw badRequest("You can't send a gift to yourself.", 'self_gift');
  const [userAId, userBId] = me < otherId ? [me, otherId] : [otherId, me];
  const row = await db.friendship.findUnique({ where: { userAId_userBId: { userAId, userBId } } });
  if (!row?.acceptedAt) throw badRequest('You can only send gifts to your friends.', 'not_friends');
}

export async function sendGift(me: string, input: SendGiftInput): Promise<GiftResponse> {
  const { social, itemsById, config } = getGameData();
  const { coins, itemId, quantity } = input;
  const note = input.note.trim();

  const problem = findTextProblem(note, social);
  if (problem) throw badRequest(problem, 'blocked_text');
  if (coins > social.giftMaxCoins) {
    throw badRequest(`A gift can hold at most ${social.giftMaxCoins} ${config.currency.plural}.`, 'gift_too_big');
  }
  if (quantity > social.giftMaxQuantity) {
    throw badRequest(`A gift can hold at most ${social.giftMaxQuantity} of an item.`, 'gift_too_big');
  }
  if (itemId !== null && !itemsById.has(itemId)) throw notFound("That item doesn't exist.", 'item_not_found');
  if (coins === 0 && (itemId === null || quantity === 0)) throw badRequest('Put some coins or an item in the gift.', 'empty_gift');

  await requireFriend(prisma, me, input.to);

  return prisma.$transaction(async (tx) => {
    const now = clock.now();
    // Count first; throwing anywhere below rolls the count back too.
    const counter = await tx.dailyCounter.upsert({
      where: { userId_dayKey_key: { userId: me, dayKey: today(), key: GIFTS_SENT_KEY } },
      create: { userId: me, dayKey: today(), key: GIFTS_SENT_KEY, amount: 1 },
      update: { amount: { increment: 1 } },
    });
    if (counter.amount > social.giftsPerDay) {
      throw conflict(`You can send ${social.giftsPerDay} gifts a day. Try again tomorrow!`, 'gifts_limited');
    }

    const gift = await tx.gift.create({
      data: { senderId: me, recipientId: input.to, coins, itemId, quantity: itemId ? quantity : 0, note, createdAt: now },
      include: withNames,
    });
    let balance: number | null = null;
    if (coins > 0) balance = await debit(tx, me, coins, 'gift:send', gift.id);
    if (itemId) {
      // Spare copies only: furniture in a room or clothes a pet is wearing can't be given away.
      await requireAvailable(tx, me, new Map([[itemId, quantity]]));
      await removeItem(tx, me, itemId, quantity);
      // Check again now that this transaction holds the write lock, in case something else
      // placed or wore a copy in between.
      await requireAvailable(tx, me, new Map([[itemId, 0]]));
    }
    balance ??= (await tx.user.findUniqueOrThrow({ where: { id: me }, select: { coins: true } })).coins;
    return { gift: toDTO(gift, 'sent'), coins: balance };
  });
}

/** Unwraps a gift you received. Opening one that's already open just shows it again. */
export async function openGift(me: string, giftId: string): Promise<GiftResponse> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.gift.updateMany({
      where: { id: giftId, recipientId: me, openedAt: null },
      data: { openedAt: clock.now() },
    });
    const gift = await findGift(tx, giftId);
    if (!gift || gift.recipientId !== me) throw notFound("That gift isn't here anymore.", 'gift_not_found');

    let balance: number | null = null;
    if (count === 1) {
      if (gift.coins > 0) balance = await credit(tx, me, gift.coins, 'gift:open', gift.id);
      if (gift.itemId && gift.quantity > 0) await addItem(tx, me, gift.itemId, gift.quantity);
    }
    balance ??= (await tx.user.findUniqueOrThrow({ where: { id: me }, select: { coins: true } })).coins;
    return { gift: toDTO(gift, 'received'), coins: balance };
  });
}
