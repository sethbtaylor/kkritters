// The farm level's layout, shared so the server can check where things go and the client can
// draw them in the same places. Everything is in grid cells (FARM_CELL pixels each), measured
// from the land's top-left corner. Land grows to the right and down, so nothing already built
// ever ends up outside it, and the garden and the gate (both on the left) never move.

/** Pixels per grid cell when the farm is drawn. */
export const FARM_CELL = 64;

/** The fixed garden area: row slots in two columns, top-left of the land. */
export const FARM_GARDEN = { x: 2, y: 2, cols: 2, slotW: 7, gapX: 1, pitch: 2 } as const;

export interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where row slot `slot` is (slot 0 top-left, then across, then down). */
export function gardenSlotRect(slot: number): CellRect {
  const g = FARM_GARDEN;
  return { x: g.x + (slot % g.cols) * (g.slotW + g.gapX), y: g.y + Math.floor(slot / g.cols) * g.pitch, w: g.slotW, h: 1 };
}

/** The whole garden area for `maxRows` slots. */
export function gardenRect(maxRows: number): CellRect {
  const g = FARM_GARDEN;
  const lines = Math.ceil(maxRows / g.cols);
  return { x: g.x, y: g.y, w: g.cols * g.slotW + (g.cols - 1) * g.gapX, h: (lines - 1) * g.pitch + 1 };
}

/** The opening in the left fence, back out to the world. */
export const FARM_GATE: CellRect = { x: 0, y: 13, w: 1, h: 3 };
/** Kept clear in front of the gate so you can always walk in. */
export const FARM_GATE_CLEAR: CellRect = { x: 0, y: 12, w: 5, h: 5 };
/** Where you start, just inside the gate (cells, not whole numbers). */
export const FARM_SPAWN = { x: 1.6, y: 14.6 };

/** The live-walkers area of one player's farm. */
export const farmArea = (ownerId: string) => `farm-${ownerId}`;
export const isFarmArea = (area: string) => area.startsWith('farm-');
/** Bigger than any farm, in pixels (positions are sent in pixels). */
export const FARM_MAX_PX = 4096;

export function rectsOverlap(a: CellRect, b: CellRect) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const grow = (r: CellRect, by: number): CellRect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });

/**
 * Why something of size w x h can't go at (x, y), or null if it can. It has to sit inside the
 * fence (one cell in from the edge), clear of the garden (with a path around it), the gate,
 * and everything else already built.
 */
export function farmPlacementProblem(land: { w: number; h: number }, maxRows: number, spot: CellRect, others: CellRect[]): string | null {
  const { x, y, w, h } = spot;
  if (![x, y, w, h].every(Number.isInteger)) return 'That spot is not on the farm.';
  if (x < 1 || y < 1 || x + w > land.w - 1 || y + h > land.h - 1) return "That doesn't fit inside your fence.";
  if (rectsOverlap(spot, grow(gardenRect(maxRows), 1))) return "That's the garden! Build somewhere else.";
  if (rectsOverlap(spot, FARM_GATE_CLEAR)) return 'Keep the gate clear so you can get in.';
  if (others.some((o) => rectsOverlap(spot, o))) return 'Something is already there.';
  return null;
}
