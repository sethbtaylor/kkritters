import { createInviteCode } from '../src/auth/invites.ts';
import { registerUser } from '../src/auth/service.ts';
import { prisma } from '../src/db.ts';
import { getGameData, setGameData, type GameData } from '../src/gameData.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { addItem } from '../src/services/inventory.ts';

let counter = 0;

/** Registers a player through the real signup flow (invite, starting coins, starter kit). */
export async function createPlayer(name = `player${++counter}`) {
  const invite = await createInviteCode(prisma, { maxUses: 1 });
  const { user, token } = await registerUser({ username: name, password: 'password123', inviteCode: invite.code });
  return { ...user, token };
}

export async function setCoins(userId: string, coins: number) {
  await prisma.user.update({ where: { id: userId }, data: { coins } });
}

export async function getCoins(userId: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).coins;
}

export async function giveItem(userId: string, itemId: string, quantity = 1) {
  await prisma.$transaction((tx) => addItem(tx, userId, itemId, quantity));
}

/** Sum of every ledger delta for a user; should always equal their balance. */
export async function ledgerTotal(userId: string) {
  const { _sum } = await prisma.coinLedger.aggregate({ where: { userId }, _sum: { delta: true } });
  return _sum.delta ?? 0;
}

/** Runs a test against a tweaked copy of the game data. */
export function patchGameData(patch: (data: GameData) => void) {
  const data = structuredClone(getGameData());
  patch(data);
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  data.itemsById = byId(data.items);
  data.speciesById = byId(data.species);
  data.colorsById = byId(data.colors);
  data.roomsById = byId(data.rooms);
  data.minigamesById = byId(data.minigames);
  data.triviaById = byId(data.trivia);
  data.vehiclesById = byId(data.vehicles);
  data.themesById = byId(data.themes);
  data.homesById = byId(data.homes);
  setGameData(data);
  return data;
}

export const firstItem = (category: string) => {
  const item = getGameData().items.find((i) => i.category === category && i.buyable && !i.retired);
  if (!item) throw new Error(`no ${category} item in items.json`);
  return item;
};

/** Places a closet in the first room of the player's current home, so their pets can change clothes. */
export async function placeCloset(userId: string, itemId = 'furniture.birch_closet') {
  const room = (await getHouse(userId)).rooms[0]!;
  await giveItem(userId, itemId);
  await saveRoom(userId, room.id, { wallpaperId: room.wallpaperId, floorId: room.floorId, placements: [...room.placements, { itemId, x: 0, y: 0, rotation: 0 }] });
  return room;
}
