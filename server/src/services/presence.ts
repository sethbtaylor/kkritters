// Who is walking around town right now, in which area (the street or a place), and where.
// In memory only: it's gone when you leave. Positions come from the walker's browser (it's
// only where a pet is drawn, nothing is won or lost by it), but they are checked and clamped,
// and the pet's look and the ride always come from the database.
import { FARM_MAX_PX, isFarmArea, STREET_AREA, WORLD_AREA, WORLD_SIZE, type ChatPersonDTO, type TownSpot, type TownWalkerDTO } from '@kk/shared';
import { prisma } from '../db.ts';

/** Ignore moves sent faster than this (a browser sends about one every 100ms while walking). */
export const MIN_MOVE_GAP_MS = 40;
/** Bigger than any room, so a bad number can't put a pet far off screen. */
const MAX_ROOM_COORD = 40;
/** Bigger than the town map (in cells). */
const MAX_TOWN_COORD = 200;
/** How high a flying ride can be, in cells. */
const MAX_ALT = 5;
/** Seats on the Ferris wheel (client town/map.ts FERRIS.seats). */
const FERRIS_SEATS = 8;

export interface TownMove extends TownSpot {
  area: string;
  petId: string;
  rideId: string | null;
  seat: number | null;
}

const ID = /^[a-z0-9_-]{1,40}$/;

/** A move from a browser, or null if it isn't one. */
export function readMove(input: unknown): TownMove | null {
  if (!input || typeof input !== 'object') return null;
  const m = input as Record<string, unknown>;
  const { x, y, petId, area } = m;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (typeof petId !== 'string' || !petId || petId.length > 40) return null;
  if (typeof area !== 'string' || !ID.test(area)) return null;
  const world = area === WORLD_AREA;
  // A farm is measured in pixels, like the world, but has no rides.
  const farm = isFarmArea(area);
  // The street and the world are outdoors: rides and the Ferris wheel only exist there.
  const street = area === STREET_AREA || world;
  const clamp = (n: number, max: number) => Math.round(Math.min(max, Math.max(0, n)) * 100) / 100;
  const rideId = street && typeof m.rideId === 'string' && ID.test(m.rideId) ? m.rideId : null;
  const alt = rideId && typeof m.alt === 'number' && Number.isFinite(m.alt) ? clamp(m.alt, MAX_ALT) : 0;
  const seat = street && Number.isInteger(m.seat) && (m.seat as number) >= 0 && (m.seat as number) < FERRIS_SEATS ? (m.seat as number) : null;
  return {
    area,
    petId,
    x: clamp(x, world ? WORLD_SIZE.w : farm ? FARM_MAX_PX : street ? MAX_TOWN_COORD : MAX_ROOM_COORD),
    y: clamp(y, world ? WORLD_SIZE.h : farm ? FARM_MAX_PX : street ? MAX_TOWN_COORD : MAX_ROOM_COORD),
    facing: m.facing === -1 ? -1 : 1,
    moving: m.moving === true,
    rideId: seat === null ? rideId : null,
    alt: seat === null ? alt : 0,
    seat,
  };
}

export type PetLooks = TownWalkerDTO['pet'];

/** The look of one of your own pets, or null if it isn't yours. */
export async function petLooks(userId: string, petId: string): Promise<PetLooks | null> {
  const pet = await prisma.pet.findFirst({
    where: { id: petId, ownerId: userId },
    select: { speciesId: true, colorId: true, equipment: { select: { slot: true, itemId: true } } },
  });
  if (!pet) return null;
  return { speciesId: pet.speciesId, colorId: pet.colorId, outfit: Object.fromEntries(pet.equipment.map((e) => [e.slot, e.itemId])) };
}

/** Whether you own this ride (you can only be seen driving your own). */
export async function ownsRide(userId: string, vehicleId: string) {
  return !!(await prisma.userVehicle.findUnique({ where: { userId_vehicleId: { userId, vehicleId } }, select: { userId: true } }));
}

interface Entry {
  socketId: string;
  walker: TownWalkerDTO;
}

export class TownPresence {
  /** user id -> where they are. With two tabs open, the one that moved last wins. */
  private walkers = new Map<string, Entry>();

  /** Everyone in one area. */
  list(area: string): TownWalkerDTO[] {
    return [...this.walkers.values()].filter((e) => e.walker.area === area).map((e) => e.walker);
  }

  areaOf(userId: string) {
    return this.walkers.get(userId)?.walker.area ?? null;
  }

  move(socketId: string, person: ChatPersonDTO, pet: PetLooks, move: TownMove): TownWalkerDTO {
    const { petId: _pet, ...spot } = move;
    const walker: TownWalkerDTO = { ...spot, userId: person.id, displayName: person.displayName, pet };
    this.walkers.set(person.id, { socketId, walker });
    return walker;
  }

  /** A tab closed or left town. Returns the area they left, or null if another tab still has them. */
  leave(socketId: string, userId: string): string | null {
    const entry = this.walkers.get(userId);
    if (entry?.socketId !== socketId) return null;
    this.walkers.delete(userId);
    return entry.walker.area;
  }
}
