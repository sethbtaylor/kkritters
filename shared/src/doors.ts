// Doorways between rooms. Which rooms connect comes from the home's floor plan (homes.json):
// any two rooms whose plan boxes share an edge get a door on that wall, in both rooms.
// Where along the wall each door sits is the player's choice (saved per room), with an
// even spread as the default.
import type { Home, RoomType } from './config-schema.ts';

export type DoorSide = 'north' | 'south' | 'east' | 'west';

export interface DoorLink {
  toRoomTypeId: string;
  side: DoorSide;
}

/** Door spots a player has chosen for one room: the room on the other side -> cell along the wall. */
export type DoorSpots = Record<string, number>;

/** Every doorway leading out of each room type in this home, keyed by room type id. */
export function doorLinksOf(home: Home): Record<string, DoorLink[]> {
  const links: Record<string, DoorLink[]> = {};
  const add = (from: string, side: DoorSide, toRoomTypeId: string) => (links[from] ??= []).push({ toRoomTypeId, side });
  const rooms = home.rooms;
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i]!;
      const b = rooms[j]!;
      const xOverlap = Math.max(a.x, b.x) < Math.min(a.x + a.w, b.x + b.w);
      const yOverlap = Math.max(a.y, b.y) < Math.min(a.y + a.h, b.y + b.h);
      if (xOverlap && a.y + a.h === b.y) {
        add(a.roomTypeId, 'south', b.roomTypeId);
        add(b.roomTypeId, 'north', a.roomTypeId);
      } else if (xOverlap && b.y + b.h === a.y) {
        add(a.roomTypeId, 'north', b.roomTypeId);
        add(b.roomTypeId, 'south', a.roomTypeId);
      } else if (yOverlap && a.x + a.w === b.x) {
        add(a.roomTypeId, 'east', b.roomTypeId);
        add(b.roomTypeId, 'west', a.roomTypeId);
      } else if (yOverlap && b.x + b.w === a.x) {
        add(a.roomTypeId, 'west', b.roomTypeId);
        add(b.roomTypeId, 'east', a.roomTypeId);
      }
    }
  }
  return links;
}

/** How many cells a door can slide along on this wall. */
export function doorWallLength(side: DoorSide, type: Pick<RoomType, 'cols' | 'floorRows'>) {
  return side === 'north' || side === 'south' ? type.cols : type.floorRows;
}

/**
 * Final spot of every door in a room: the saved spot when it's on the wall and not taken,
 * otherwise spread evenly along the wall. Returned in the same order as `links`.
 */
export function resolveDoorSpots(links: DoorLink[], type: Pick<RoomType, 'cols' | 'floorRows'>, saved: DoorSpots = {}): number[] {
  const taken = new Map<DoorSide, Set<number>>();
  const takenOn = (side: DoorSide) => taken.get(side) ?? taken.set(side, new Set()).get(side)!;
  const out: (number | null)[] = links.map((link) => {
    const len = doorWallLength(link.side, type);
    const pos = saved[link.toRoomTypeId];
    if (pos === undefined || !Number.isInteger(pos) || pos < 0 || pos >= len || takenOn(link.side).has(pos)) return null;
    takenOn(link.side).add(pos);
    return pos;
  });
  links.forEach((link, i) => {
    if (out[i] !== null) return;
    const sameSide = links.filter((l) => l.side === link.side);
    const len = doorWallLength(link.side, type);
    const frac = (sameSide.indexOf(link) + 1) / (sameSide.length + 1);
    let pos = Math.max(0, Math.min(len - 1, Math.floor(len * frac)));
    // Nudge off any taken spot.
    for (let step = 0; step < len && takenOn(link.side).has(pos); step++) pos = (pos + 1) % len;
    takenOn(link.side).add(pos);
    out[i] = pos;
  });
  return out as number[];
}

/** Why a set of chosen door spots can't be saved for this room, or null if it's fine. */
export function doorSpotProblem(spots: DoorSpots, links: DoorLink[], type: Pick<RoomType, 'cols' | 'floorRows'>): string | null {
  const used = new Set<string>();
  for (const [toRoomTypeId, pos] of Object.entries(spots)) {
    const link = links.find((l) => l.toRoomTypeId === toRoomTypeId);
    if (!link) return "That door doesn't lead anywhere.";
    if (!Number.isInteger(pos) || pos < 0 || pos >= doorWallLength(link.side, type)) return 'That door is off the wall.';
    const key = `${link.side}:${pos}`;
    if (used.has(key)) return "Two doors can't share the same spot.";
    used.add(key);
  }
  return null;
}
