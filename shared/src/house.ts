// Room layout geometry, shared so the editor can show the same "fits / doesn't fit"
// answer the server will give. Ownership is checked separately on the server.
import type { FurnitureItem, Item, RoomType } from './config-schema.ts';

export type Layer = FurnitureItem['placement'];
export const ROTATIONS = [0, 90, 180, 270] as const;

export interface PlacementInput {
  itemId: string;
  x: number;
  y: number;
  rotation: number;
}

export interface LayoutProblem {
  /** Index into the placements array. */
  index: number;
  message: string;
}

/** Turned sideways (90/270) swaps width and depth. Wall items only flip, they never turn sideways. */
export function footprintOf(item: FurnitureItem, rotation: number) {
  const { w, h } = item.footprint;
  const sideways = (rotation === 90 || rotation === 270) && item.placement !== 'wall';
  return sideways ? { w: h, h: w } : { w, h };
}

/** Wall items live on the wall grid; floor items and rugs share the floor grid. */
export function rowsFor(layer: Layer, room: RoomType) {
  return layer === 'wall' ? room.wallRows : room.floorRows;
}

export function nextRotation(rotation: number) {
  return ROTATIONS[(ROTATIONS.indexOf(rotation as (typeof ROTATIONS)[number]) + 1) % ROTATIONS.length]!;
}

/**
 * Everything wrong with a layout's geometry: non-furniture, bad rotations, out of bounds,
 * overlaps. Rugs only collide with other rugs, so furniture can stand on them.
 */
export function layoutProblems(
  placements: PlacementInput[],
  room: RoomType,
  getItem: (id: string) => Item | undefined,
): LayoutProblem[] {
  const problems: LayoutProblem[] = [];
  const occupied: Record<Layer, Map<string, number>> = { floor: new Map(), wall: new Map(), rug: new Map() };

  placements.forEach((p, index) => {
    const item = getItem(p.itemId);
    if (!item || item.category !== 'furniture') {
      problems.push({ index, message: "That isn't furniture." });
      return;
    }
    if (!(ROTATIONS as readonly number[]).includes(p.rotation) || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
      problems.push({ index, message: `${item.name} has a bad position.` });
      return;
    }
    const { w, h } = footprintOf(item, p.rotation);
    if (p.x < 0 || p.y < 0 || p.x + w > room.cols || p.y + h > rowsFor(item.placement, room)) {
      problems.push({ index, message: `${item.name} doesn't fit there.` });
      return;
    }
    const cells = occupied[item.placement];
    let overlaps = false;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        const key = `${p.x + dx}:${p.y + dy}`;
        if (cells.has(key)) overlaps = true;
        else cells.set(key, index);
      }
    }
    if (overlaps) problems.push({ index, message: `${item.name} is bumping into something.` });
  });

  return problems;
}
