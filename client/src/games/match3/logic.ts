// Pure match-3 rules. The canvas component handles drawing and animation.

export interface Tile {
  id: number;
  kind: number;
}

export type Grid = (Tile | null)[][]; // [row][col]
export interface Cell {
  r: number;
  c: number;
}

/** Small seeded random generator so a round's board comes from the server's seed. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextId = 1;
export const makeTile = (kind: number): Tile => ({ id: nextId++, kind });

export function createGrid(size: number, kinds: number, rand: () => number): Grid {
  for (;;) {
    const grid: Grid = [];
    for (let r = 0; r < size; r++) {
      const row: (Tile | null)[] = [];
      for (let c = 0; c < size; c++) {
        let kind: number;
        // Avoid starting with ready-made matches.
        do {
          kind = Math.floor(rand() * kinds);
        } while (
          (c >= 2 && row[c - 1]!.kind === kind && row[c - 2]!.kind === kind) ||
          (r >= 2 && grid[r - 1]![c]!.kind === kind && grid[r - 2]![c]!.kind === kind)
        );
        row.push(makeTile(kind));
      }
      grid.push(row);
    }
    if (hasMoves(grid)) return grid;
  }
}

/** Cells that are part of a horizontal or vertical run of 3+. */
export function findMatches(grid: Grid): Cell[] {
  const size = grid.length;
  const hit = new Set<string>();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const kind = grid[r]![c]?.kind;
      if (kind === undefined) continue;
      let run = 1;
      while (c + run < size && grid[r]![c + run]?.kind === kind) run++;
      if (run >= 3) for (let i = 0; i < run; i++) hit.add(`${r},${c + i}`);
      run = 1;
      while (r + run < size && grid[r + run]![c]?.kind === kind) run++;
      if (run >= 3) for (let i = 0; i < run; i++) hit.add(`${r + i},${c}`);
    }
  }
  return [...hit].map((k) => {
    const [r, c] = k.split(',').map(Number);
    return { r: r!, c: c! };
  });
}

export function swap(grid: Grid, a: Cell, b: Cell) {
  const t = grid[a.r]![a.c]!;
  grid[a.r]![a.c] = grid[b.r]![b.c]!;
  grid[b.r]![b.c] = t;
}

export const adjacent = (a: Cell, b: Cell) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;

export function hasMoves(grid: Grid): boolean {
  const size = grid.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      for (const [dr, dc] of [
        [0, 1],
        [1, 0],
      ] as const) {
        const b = { r: r + dr, c: c + dc };
        if (b.r >= size || b.c >= size) continue;
        swap(grid, { r, c }, b);
        const ok = findMatches(grid).length > 0;
        swap(grid, { r, c }, b);
        if (ok) return true;
      }
    }
  }
  return false;
}

/** Drops tiles into gaps and fills the top with new ones. Returns the new tiles' starting rows (above the board). */
export function collapse(grid: Grid, kinds: number, rand: () => number) {
  const size = grid.length;
  const spawned: { tile: Tile; c: number; fromRow: number }[] = [];
  for (let c = 0; c < size; c++) {
    let write = size - 1;
    for (let r = size - 1; r >= 0; r--) {
      const t = grid[r]![c];
      if (t) {
        grid[r]![c] = null;
        grid[write]![c] = t;
        write--;
      }
    }
    const missing = write + 1;
    for (let r = write; r >= 0; r--) {
      const tile = makeTile(Math.floor(rand() * kinds));
      grid[r]![c] = tile;
      spawned.push({ tile, c, fromRow: r - missing });
    }
  }
  return spawned;
}

/** Points for clearing `count` tiles in cascade step `chain` (1 = the player's own move). */
export function pointsFor(count: number, chain: number) {
  return (count * 10 + Math.max(0, count - 3) * 20) * chain;
}
