// The park: see the other players in this invite-only game and visit their homes.
// Only display names, pets and rooms are shown, and visiting never changes anything.
import { STARTER_HOME, type FriendStatus, type NeighborHomeDTO, type ParkPlayerDTO, type VisitHomeDTO } from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { notFound } from '../lib/errors.ts';
import { friendStatuses } from './friends.ts';
import { getHouse } from './house.ts';
import { listPets } from './pets.ts';

export const publicPlayer = {
  id: true,
  displayName: true,
  activeVehicleId: true,
  _count: { select: { pets: true } },
  pets: { select: { speciesId: true, colorId: true, equipment: true }, orderBy: { createdAt: 'asc' }, take: 1 },
} as const;

type PublicPlayerRow = {
  id: string;
  displayName: string;
  activeVehicleId: string | null;
  _count: { pets: number };
  pets: { speciesId: string; colorId: string; equipment: { slot: string; itemId: string }[] }[];
};

export function toParkPlayer(row: PublicPlayerRow, friend: FriendStatus): ParkPlayerDTO {
  const first = row.pets[0];
  const vehicleId = row.activeVehicleId && getGameData().vehiclesById.has(row.activeVehicleId) ? row.activeVehicleId : null;
  return {
    id: row.id,
    displayName: row.displayName,
    petCount: row._count.pets,
    vehicleId,
    friend,
    pet: first
      ? {
          speciesId: first.speciesId,
          colorId: first.colorId,
          outfit: Object.fromEntries(first.equipment.map((e) => [e.slot, e.itemId])),
        }
      : null,
  };
}

export async function listParkPlayers(viewerId: string): Promise<ParkPlayerDTO[]> {
  const [rows, statuses] = await Promise.all([
    prisma.user.findMany({ where: { id: { not: viewerId } }, select: publicPlayer, orderBy: { displayName: 'asc' } }),
    friendStatuses(prisma, viewerId),
  ]);
  // Friends first, so they get the nicest spots in the park.
  const players = rows.map((r) => toParkPlayer(r, statuses.get(r.id) ?? 'none'));
  return [...players.filter((p) => p.friend === 'friends'), ...players.filter((p) => p.friend !== 'friends')];
}

/**
 * Everyone's home (yours too), oldest account first. The client gives lot N to the Nth home,
 * so lots never move when someone new signs up.
 */
export async function listNeighborhood(): Promise<NeighborHomeDTO[]> {
  const { homesById } = getGameData();
  const rows = await prisma.user.findMany({ select: { id: true, displayName: true, homeId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return rows.map((r) => ({ userId: r.id, displayName: r.displayName, homeId: homesById.has(r.homeId) ? r.homeId : STARTER_HOME }));
}

export async function visitHome(viewerId: string, userId: string): Promise<VisitHomeDTO> {
  if (userId === viewerId) throw notFound("That's your own house! Visit it from the House tab.");
  const row = await prisma.user.findUnique({ where: { id: userId }, select: publicPlayer });
  if (!row) throw notFound("That player's home isn't available.");
  const [house, pets, statuses] = await Promise.all([
    getHouse(userId, { createFreeRooms: false }),
    listPets(userId),
    friendStatuses(prisma, viewerId),
  ]);
  return { player: toParkPlayer(row, statuses.get(userId) ?? 'none'), ...house, pets };
}
