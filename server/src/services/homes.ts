// Buying a home at the Real Estate Office and moving between homes you own. Moving packs
// up: the old home's rooms are deleted, so everything placed in them is back in the bag
// (placed furniture only ever counted as "in use"), and garden crops are lost.
import type { MoveHomeResponse } from '@kk/shared';
import { prisma, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { ownedHomeIds } from './house.ts';
import { debit } from './wallet.ts';

async function moveInto(tx: Tx, userId: string, homeId: string) {
  await tx.room.deleteMany({ where: { userId } });
  await tx.user.update({ where: { id: userId }, data: { homeId } });
}

export async function buyHome(userId: string, homeId: string): Promise<MoveHomeResponse> {
  const home = getGameData().homesById.get(homeId);
  if (!home) throw notFound("That home isn't for sale.", 'not_for_sale');
  if (home.price === 0) throw conflict('Everyone already has this home.', 'already_owned');
  return prisma.$transaction(async (tx) => {
    const owned = await tx.userHome.findUnique({ where: { userId_homeId: { userId, homeId } } });
    if (owned) throw conflict('You already own this home.', 'already_owned');
    const coins = await debit(tx, userId, home.price, 'home:buy', homeId);
    await tx.userHome.create({ data: { userId, homeId } });
    await moveInto(tx, userId, homeId);
    return { homeId, ownedHomes: await ownedHomeIds(tx, userId), coins };
  });
}

export async function moveHome(userId: string, homeId: string): Promise<MoveHomeResponse> {
  if (!getGameData().homesById.has(homeId)) throw notFound("That home doesn't exist.");
  return prisma.$transaction(async (tx) => {
    const ownedHomes = await ownedHomeIds(tx, userId);
    if (!ownedHomes.includes(homeId)) throw badRequest("You don't own that home yet.", 'home_not_owned');
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { homeId: true, coins: true } });
    if (user.homeId === homeId) throw conflict('You already live there.', 'already_home');
    await moveInto(tx, userId, homeId);
    return { homeId, ownedHomes, coins: user.coins };
  });
}
