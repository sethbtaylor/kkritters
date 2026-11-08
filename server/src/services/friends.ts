// Friends: ask another player to be friends; they accept or say no. Each pair of players has at
// most one Friendship row (smaller id first), so the same pair can't end up with two requests.
import type { FriendActionResponse, FriendsDTO, FriendStatus } from '@kk/shared';
import { Prisma, prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { publicPlayer, toParkPlayer } from './park.ts';
import { cancelTradesBetween } from './trades.ts';

/** DailyCounter key: friend requests sent today. */
export const FRIEND_REQUESTS_KEY = 'friend:requests';

type Row = { userAId: string; userBId: string; requesterId: string; acceptedAt: Date | null };

const pair = (a: string, b: string) => (a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a });
const pairWhere = (a: string, b: string) => ({ userAId_userBId: pair(a, b) });
const otherOf = (row: Row, me: string) => (row.userAId === me ? row.userBId : row.userAId);

function statusOf(row: Row | null, me: string): FriendStatus {
  if (!row) return 'none';
  if (row.acceptedAt) return 'friends';
  return row.requesterId === me ? 'sent' : 'received';
}

/** How the viewer stands with every player they have a Friendship row with. */
export async function friendStatuses(db: Db, me: string): Promise<Map<string, FriendStatus>> {
  const rows = await db.friendship.findMany({ where: { OR: [{ userAId: me }, { userBId: me }] } });
  return new Map(rows.map((r) => [otherOf(r, me), statusOf(r, me)]));
}

export async function listFriends(me: string): Promise<FriendsDTO> {
  const statuses = await friendStatuses(prisma, me);
  const users = await prisma.user.findMany({
    where: { id: { in: [...statuses.keys()] } },
    select: publicPlayer,
    orderBy: { displayName: 'asc' },
  });
  const players = users.map((u) => toParkPlayer(u, statuses.get(u.id) ?? 'none'));
  return {
    friends: players.filter((p) => p.friend === 'friends'),
    incoming: players.filter((p) => p.friend === 'received'),
    outgoing: players.filter((p) => p.friend === 'sent'),
  };
}

async function requireOtherPlayer(me: string, otherId: string) {
  if (otherId === me) throw badRequest("You're already your own best friend!", 'self_friend');
  const other = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true } });
  if (!other) throw notFound("We couldn't find that player.", 'player_not_found');
}

/**
 * Asks to be friends. If they already asked you, this says yes instead. Asking again while a
 * request is waiting changes nothing and doesn't count toward the daily limit.
 */
export async function addFriend(me: string, otherId: string): Promise<FriendActionResponse> {
  await requireOtherPlayer(me, otherId);
  try {
    return await prisma.$transaction(async (tx) => {
      const now = clock.now();
      const row = await tx.friendship.findUnique({ where: pairWhere(me, otherId) });
      const status = statusOf(row, me);
      if (status === 'friends' || status === 'sent') return { friend: status };
      if (status === 'received') {
        await tx.friendship.updateMany({ where: { ...pair(me, otherId), acceptedAt: null }, data: { acceptedAt: now } });
        return { friend: 'friends' as const };
      }

      // Count first; throwing rolls the count back.
      const { friendRequestsPerDay } = getGameData().social;
      const day = dayKey(now, getGameData().config.dailyResetTimezone);
      const counter = await tx.dailyCounter.upsert({
        where: { userId_dayKey_key: { userId: me, dayKey: day, key: FRIEND_REQUESTS_KEY } },
        create: { userId: me, dayKey: day, key: FRIEND_REQUESTS_KEY, amount: 1 },
        update: { amount: { increment: 1 } },
      });
      if (counter.amount > friendRequestsPerDay) {
        throw conflict(`You can send ${friendRequestsPerDay} friend requests a day. Try again tomorrow!`, 'friend_requests_limited');
      }
      await tx.friendship.create({ data: { ...pair(me, otherId), requesterId: me, createdAt: now } });
      return { friend: 'sent' as const };
    });
  } catch (err) {
    // They asked us at the very same moment: their row won, so now it's a request to answer.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return addFriend(me, otherId);
    throw err;
  }
}

/** Says yes to a request the other player sent. */
export async function acceptFriend(me: string, otherId: string): Promise<FriendActionResponse> {
  const { count } = await prisma.friendship.updateMany({
    where: { ...pair(me, otherId), requesterId: otherId, acceptedAt: null },
    data: { acceptedAt: clock.now() },
  });
  if (count === 0) {
    const row = await prisma.friendship.findUnique({ where: pairWhere(me, otherId) });
    if (statusOf(row, me) !== 'friends') throw notFound("That friend request isn't there anymore.", 'no_request');
  }
  return { friend: 'friends' };
}

/** Says no to a request, takes back one you sent, or stops being friends. All the same row. */
export async function removeFriend(me: string, otherId: string): Promise<FriendActionResponse> {
  if (otherId !== me) {
    await prisma.$transaction(async (tx) => {
      await tx.friendship.deleteMany({ where: pair(me, otherId) });
      await cancelTradesBetween(tx, me, otherId);
    });
  }
  return { friend: 'none' };
}
