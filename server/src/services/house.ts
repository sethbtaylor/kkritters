import { doorLinksOf, doorSpotProblem, layoutProblems, STARTER_HOME, type HouseDTO, type RoomDTO, type SaveRoomRequest } from '@kk/shared';
import { prisma, type Db, type Room } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { requireAvailable } from './inventory.ts';
import { BARNYARD_ROOM, farmAnimalOf, nestsDTO, syncNests } from './farm.ts';
import { cropsDTO, GARDEN_ROOM, isGardenPlot } from './garden.ts';

type RoomWithPlacements = Room & {
  placements: { itemId: string; x: number; y: number; rotation: number }[];
  crops: { x: number; y: number; seedId: string; plantedAt: Date }[];
  nests: { x: number; y: number; since: Date }[];
  doors: { toRoomTypeId: string; pos: number }[];
};

function toRoomDTO(room: RoomWithPlacements): RoomDTO {
  return {
    id: room.id,
    roomTypeId: room.roomTypeId,
    wallpaperId: room.wallpaperId,
    floorId: room.floorId,
    placements: room.placements.map(({ itemId, x, y, rotation }) => ({ itemId, x, y, rotation })),
    crops: cropsDTO(room.crops),
    nests: nestsDTO(room.nests),
    doors: Object.fromEntries(room.doors.map((d) => [d.toRoomTypeId, d.pos])),
  };
}

/** The player's current home, falling back to the starter apartment if homes.json dropped it. */
export function homeOf(homeId: string) {
  const { homesById } = getGameData();
  return homesById.get(homeId) ?? homesById.get(STARTER_HOME)!;
}

/** Every free home, plus the ones this player bought. */
export async function ownedHomeIds(db: Db, userId: string) {
  const bought = await db.userHome.findMany({ where: { userId }, select: { homeId: true } });
  const ids = new Set(bought.map((h) => h.homeId));
  return getGameData().homes.filter((h) => h.price === 0 || ids.has(h.id)).map((h) => h.id);
}

/** Creates any of the home's rooms the player doesn't have yet (new players, or rooms added to homes.json). */
async function ensureRooms(db: Db, userId: string, roomTypeIds: string[]) {
  for (const roomTypeId of roomTypeIds) {
    await db.room.upsert({
      where: { userId_roomTypeId: { userId, roomTypeId } },
      create: { userId, roomTypeId },
      update: {},
    });
  }
}

/** `createFreeRooms: false` for read-only views (visiting someone else's home). */
export async function getHouse(userId: string, { createFreeRooms = true } = {}): Promise<HouseDTO> {
  const [user, ownedHomes] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { homeId: true } }),
    ownedHomeIds(prisma, userId),
  ]);
  const home = homeOf(user.homeId);
  if (createFreeRooms) await ensureRooms(prisma, userId, home.roomTypeIds);
  // Load crop rows with each room so the garden view has the persisted growth state.
  const rooms = await prisma.room.findMany({
    where: { userId, roomTypeId: { in: home.roomTypeIds } },
    include: { placements: true, crops: true, nests: true, doors: true },
  });
  const order = home.roomTypeIds;
  return {
    homeId: home.id,
    ownedHomes,
    rooms: rooms.sort((a, b) => order.indexOf(a.roomTypeId) - order.indexOf(b.roomTypeId)).map(toRoomDTO),
  };
}

/**
 * Replaces a room's wallpaper, floor and every placed item in one go. The server re-checks
 * the geometry (same rules the editor uses) and that the player owns enough spare copies.
 */
export async function saveRoom(userId: string, roomId: string, input: SaveRoomRequest) {
  const { itemsById, roomsById } = getGameData();

  return prisma.$transaction(async (tx) => {
    const room = await tx.room.findFirst({ where: { id: roomId, userId } });
    if (!room) throw notFound("We couldn't find that room.");
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { homeId: true } });
    const home = homeOf(user.homeId);
    if (!home.roomTypeIds.includes(room.roomTypeId)) throw notFound("That room isn't in your home.");
    const type = roomsById.get(room.roomTypeId);
    if (!type) throw notFound("That room doesn't exist anymore.");
    if (input.doors) {
      const doorProblem = doorSpotProblem(input.doors, doorLinksOf(home)[room.roomTypeId] ?? [], type);
      if (doorProblem) throw badRequest(doorProblem, 'bad_doors');
    }

    const problems = layoutProblems(input.placements, type, (id) => itemsById.get(id));
    if (problems.length) throw badRequest(problems[0]!.message, 'bad_layout', { problems });
    if (room.roomTypeId !== GARDEN_ROOM && input.placements.some((p) => isGardenPlot(p.itemId))) {
      throw badRequest('Garden patches can only be placed in the Garden.', 'garden_only');
    }
    if (room.roomTypeId !== BARNYARD_ROOM && input.placements.some((p) => farmAnimalOf(p.itemId))) {
      throw badRequest('Farm animals can only live in the Barnyard.', 'barnyard_only');
    }

    for (const [decorId, surface] of [
      [input.wallpaperId, 'wall'],
      [input.floorId, 'floor'],
    ] as const) {
      if (decorId === null) continue;
      const decor = itemsById.get(decorId);
      if (decor?.category !== 'decor' || decor.surface !== surface) {
        throw badRequest(surface === 'wall' ? "That isn't wallpaper." : "That isn't flooring.", 'wrong_item');
      }
    }

    const needed = new Map<string, number>();
    const need = (id: string | null) => id && needed.set(id, (needed.get(id) ?? 0) + 1);
    input.placements.forEach((p) => need(p.itemId));
    need(input.wallpaperId);
    need(input.floorId);
    await requireAvailable(tx, userId, needed, { roomId: room.id });

    await tx.roomPlacement.deleteMany({ where: { roomId: room.id } });
    // A crop stays only while a patch is still at its spot; moving or storing a patch clears it.
    const patchSpots = new Set(input.placements.filter((p) => isGardenPlot(p.itemId)).map((p) => `${p.x},${p.y}`));
    const previousCrops = await tx.gardenCrop.findMany({ where: { roomId: room.id } });
    const lost = previousCrops.filter((c) => !patchSpots.has(`${c.x},${c.y}`)).map((c) => c.id);
    if (lost.length) await tx.gardenCrop.deleteMany({ where: { id: { in: lost } } });
    if (input.placements.length) {
      await tx.roomPlacement.createMany({
        data: input.placements.map(({ itemId, x, y, rotation }) => ({ roomId: room.id, itemId, x, y, rotation })),
      });
    }
    await syncNests(tx, room.id, input.placements);
    if (input.doors) {
      // Only this home's doors are replaced; spots kept for rooms of another home stay for when you move back.
      await tx.roomDoorSpot.deleteMany({ where: { roomId: room.id, toRoomTypeId: { in: Object.keys(input.doors) } } });
      await tx.roomDoorSpot.createMany({
        data: Object.entries(input.doors).map(([toRoomTypeId, pos]) => ({ roomId: room.id, toRoomTypeId, pos })),
      });
    }
    const saved = await tx.room.update({
      where: { id: room.id },
      data: { wallpaperId: input.wallpaperId, floorId: input.floorId },
      include: { placements: true, crops: true, nests: true, doors: true },
    });
    return toRoomDTO(saved);
  });
}
