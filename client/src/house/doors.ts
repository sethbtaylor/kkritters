// Doorways between rooms: which rooms connect comes from the floor plan (see shared/doors.ts),
// and where each door sits along its wall is the player's choice, saved with the room.
import { doorLinksOf, resolveDoorSpots, type DoorSide, type DoorSpots, type Home, type RoomType } from '@kk/shared';

export interface RoomDoor {
  id: string;
  toRoomTypeId: string;
  toRoomName: string;
  side: DoorSide;
  /** Cell along the wall (from the left, or from the back for side walls). */
  pos: number;
  /** Cell this door sits on, in the FROM room's own walkable grid. */
  x: number;
  y: number;
  /** Where to stand when arriving through this door: one step in from the wall, so you don't land back on top of it. */
  enterX: number;
  enterY: number;
}

/** Floor cell a door on this wall leads from, and the cell one step inside. */
export function doorCells(side: DoorSide, pos: number, type: Pick<RoomType, 'cols' | 'floorRows'>) {
  const x = side === 'west' ? 0 : side === 'east' ? type.cols - 1 : pos;
  const y = side === 'north' ? 0 : side === 'south' ? type.floorRows - 1 : pos;
  const enterX = side === 'west' ? Math.min(1, type.cols - 1) : side === 'east' ? Math.max(0, type.cols - 2) : x;
  const enterY = side === 'north' ? Math.min(1, type.floorRows - 1) : side === 'south' ? Math.max(0, type.floorRows - 2) : y;
  return { x, y, enterX, enterY };
}

/** Every doorway leading out of each room type in this home, keyed by room type id. */
export function buildDoors(
  home: Home,
  roomTypeOf: (id: string) => RoomType | undefined,
  roomNameOf: (id: string) => string,
  spotsOf: (roomTypeId: string) => DoorSpots | undefined,
): Record<string, RoomDoor[]> {
  const result: Record<string, RoomDoor[]> = {};
  for (const [roomTypeId, links] of Object.entries(doorLinksOf(home))) {
    const type = roomTypeOf(roomTypeId);
    if (!type) continue;
    const spots = resolveDoorSpots(links, type, spotsOf(roomTypeId));
    result[roomTypeId] = links.map((link, i) => ({
      id: `${roomTypeId}->${link.toRoomTypeId}`,
      toRoomTypeId: link.toRoomTypeId,
      toRoomName: roomNameOf(link.toRoomTypeId),
      side: link.side,
      pos: spots[i]!,
      ...doorCells(link.side, spots[i]!, type),
    }));
  }
  return result;
}
