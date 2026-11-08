// The town map, seen from the front and a little above (like a room in the house). It's a grid
// of cells: streets run across (avenues, with a row of buildings facing each one) and down
// (lanes). Buildings stand with their front on the avenue's sidewalk and their door in the
// middle of it. Below the avenues: the beach (bottom left) and the open park (bottom right),
// with the Ferris wheel. East of the park lane: the neighborhood, where every player's home
// stands on its own lot (yours too).
//
// Rows per avenue: 4 rows of building lot, then sidewalk, 2 rows of road, sidewalk.
import { STORES } from '../lib/stores.ts';
import { cellKey, type Cell } from './places.ts';

/** Columns west of the neighborhood (the shops, the beach and the park). */
const TOWN_COLS = 38;
export const MAP_ROWS = 38;
const AVENUE_PERIOD = 8;
const LANES = [0, 18, 36];
const LANE_WIDTH = 2;
const LOT_DEPTH = 4;
/** First row below the avenues: the beach and the park. */
const OUTSIDE_TOP = 24;
/** Homes are 3 to 6 cells wide: homes.json `streetWidth` / 75. */
export const homeCells = (streetWidth: number | undefined) => Math.max(3, Math.min(6, Math.round((streetWidth ?? 300) / 75)));

/** Walking speed in cells per second. Rides go `speed` (vehicles.json) times this, a bit tamed. */
export const WALK_SPEED = 3.2;
export const RIDE_SPEED_FACTOR = 0.75;
/** How close (in cells) you have to be to your ride to hop in. */
export const RIDE_REACH = 1.6;
/** A flying ride hovers this many cells above the ground while you drive it. */
export const HOVER_CELLS = 1.4;

/** The Ferris wheel: where it stands, how big it is and how it turns (everyone sees the same turn). */
export const FERRIS = {
  /** Center of its base, in cells. */
  x: 30,
  base: 31,
  /** Wheel diameter and hub height above the base, in cells. */
  size: 6.4,
  hub: 4.4,
  seats: 8,
  /** One full turn, in ms. A ride lasts one turn. */
  turnMs: 40_000,
};

/**
 * The neighborhood: lots LOT_W cells wide on four streets (the three avenues carry on east, plus
 * Friendly Row below them). Lot N is on street N % 4, N / 4 lots in, so a lot never moves when
 * more players sign up; the streets just get longer.
 */
const HOOD_LEFT = TOWN_COLS;
const HOOD_STREETS = ['Maple Row', 'Willow Way', 'Birch Bend', 'Friendly Row'];
const LOT_W = 7;
const MIN_LOTS_PER_STREET = 3;
const MAX_LOTS_PER_STREET = 20;
/** Friendly Row's sidewalk. */
const FRIENDLY_ROW = OUTSIDE_TOP + LOT_DEPTH;

/** A player's home on the neighborhood streets. */
export interface MapHome {
  userId: string;
  name: string;
  /** The house picture (homes.json `art`) and how many cells wide it is (homeCells). */
  art: string;
  w: number;
}

/** Text on the map: a street name, or whose home this is. */
export interface MapLabel {
  key: string;
  text: string;
  x: number;
  y: number;
  kind: 'street' | 'home';
}

/** Something on the map you can use: a door, the easel, the friend board, the Ferris wheel. */
export interface Door {
  id: string;
  /** Button text, e.g. "Go into Treat Trail". */
  action: string;
  kind: 'go' | 'knock' | 'parking' | 'friends' | 'easel' | 'wheel';
  /** Where 'go' takes you. */
  to?: string;
  /** The cells to stand on to use it. */
  cells: Cell[];
}

/** A picture standing on the map: `x`/`w` in cells, bottom edge on row `base`. */
export interface Sprite {
  key: string;
  art: string;
  x: number;
  base: number;
  w: number;
  /** The door (or other thing to use) this picture is, so tapping it walks there. */
  doorId?: string;
}

export interface Strip {
  x: number;
  y: number;
  w: number;
  h: number;
  dir: 'across' | 'down';
}

interface Avenue {
  name: string;
  y: number;
}

export interface TownMap {
  cols: number;
  rows: number;
  roads: Strip[];
  sidewalks: Strip[];
  /** Park paths. */
  paths: Strip[];
  sand: Strip[];
  water: Strip[];
  labels: MapLabel[];
  sprites: Sprite[];
  doors: Door[];
  blocked: Set<string>;
  /** In front of your home's door: where you start. Null when your home isn't on the map. */
  homeSpot: Cell | null;
  /** Where your ride waits: on the road by the parking sign. */
  parking: { x: number; y: number };
  /** Where other players' pets hang out in the park when they aren't walking around. */
  parkSpots: Cell[];
  /** Middle of the park, for "Back to the Park". */
  parkCenter: { x: number; y: number };
}

interface Lot {
  id?: string;
  art: string;
  w: number;
  action?: string;
  to?: string;
}

const civic = (id: string, art: string, action: string): Lot => ({ id, art, w: 4, action, to: `/town/${id}` });
const store = (i: number): Lot => civic(STORES[i]!.id, STORES[i]!.art, `Go into ${STORES[i]!.name}`);
const scenery = (art: string, w: number): Lot => ({ art, w });

/** The first water row in a beach column: the shore curves in toward the bottom-left corner. */
const shoreRow = (x: number) => (x < 2 ? 28 : x < 5 ? 30 : x < 9 ? 32 : x < 13 ? 33 : 34);

/**
 * Builds the town with everyone's home in the neighborhood (`homes` in lot order, from
 * /api/neighborhood). Your home (`meId`) gets the parking sign, which leads to your garage
 * if your home has one.
 */
export function buildTownMap({ homes, meId, hasGarage }: { homes: MapHome[]; meId: string | null; hasGarage: boolean }): TownMap {
  const perStreet = Math.min(MAX_LOTS_PER_STREET, Math.max(MIN_LOTS_PER_STREET, Math.ceil(homes.length / HOOD_STREETS.length)));
  const lotsLeft = HOOD_LEFT + 1;
  const eastLane = lotsLeft + perStreet * LOT_W;
  const cols = eastLane + LANE_WIDTH;
  const avenues: Avenue[] = [
    { name: 'Main Street', y: 0 },
    { name: 'Acorn Avenue', y: 1 },
    { name: 'Home Lane', y: 2 },
  ].map((a) => ({ name: a.name, y: a.y * AVENUE_PERIOD + LOT_DEPTH }));

  // Each avenue has a left half (between the left and middle lanes) and a right half.
  const blocks: [Lot[], Lot[]][] = [
    [
      [civic('ride_shop', 'town-ride-shop', 'Go into the Ride Shop'), store(0), store(1)],
      [store(2), civic('doctor', 'town-doctor', 'Go into the Clinic'), scenery('town-deco-fountain', 4)],
    ],
    [
      [civic('post_office', 'town-post-office', 'Go into the Post Office'), civic('arcade', 'town-arcade', 'Go into the Arcade'), civic('job_office', 'town-job-office', 'Go into the Job Office')],
      [civic('adoption', 'town-adoption', 'Go into the Adoption Center'), civic('real_estate', 'town-real-estate', 'Go into the Real Estate Office'), scenery('town-deco-clocktower', 2)],
    ],
    [
      [civic('pizza', 'store-pizza', 'Go into Toasty Paws Pizza'), scenery('town-deco-fountain', 4), civic('soda', 'store-soda', 'Go into Fizz Burrow')],
      [scenery('town-deco-bandstand', 4), scenery('town-deco-windmill', 3), scenery('town-deco-rowhouses', 4)],
    ],
  ];

  const blocked = new Set<string>();
  const block = (x: number, y: number, w: number, h: number) => {
    for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) blocked.add(cellKey(Math.floor(x) + dx, Math.floor(y) + dy));
  };
  const sprites: Sprite[] = [];
  const doors: Door[] = [];
  const labels: MapLabel[] = [];
  let homeSpot: Cell | null = null;
  // Without your home on the map, your ride waits on Home Lane.
  let parking = { x: 8, y: 21.6 };

  blocks.forEach((halves, row) => {
    const front = avenues[row]!.y;
    halves.forEach((lots, half) => {
      const left = LANES[half]! + LANE_WIDTH;
      const right = LANES[half + 1]!;
      // Spread the lots evenly over the half.
      const used = lots.reduce((n, l) => n + l.w, 0);
      const gap = (right - left - used) / (lots.length + 1);
      let x = left + gap;
      for (const lot of lots) {
        const lx = Math.round(x);
        block(lx, front - LOT_DEPTH, lot.w, LOT_DEPTH);
        sprites.push({ key: `${lot.id ?? lot.art}-${row}-${lx}`, art: lot.art, x: lx, base: front, w: lot.w, doorId: lot.id });
        if (lot.id && lot.to && lot.action) {
          const mid = lx + lot.w / 2;
          const cells = lot.w === 1 ? [{ x: lx, y: front }] : [{ x: Math.floor(mid - 1), y: front }, { x: Math.floor(mid), y: front }];
          doors.push({ id: lot.id, action: lot.action, kind: 'go', to: lot.to, cells });
        }
        x += lot.w + gap;
      }
    });
  });

  // Out in the open: things standing on the ground (blocking `foot` rows above their base) and
  // things you can use by standing in front of them.
  const put = (art: string, x: number, base: number, w: number, foot = 1, doorId?: string) => {
    sprites.push({ key: `${art}-${x}-${base}`, art, x, base, w, doorId });
    if (foot) block(x + 0.15, base - foot, Math.max(1, Math.round(w - 0.3)), foot);
  };
  const use = (id: string, kind: Door['kind'], action: string, cells: Cell[], to?: string) => doors.push({ id, kind, action, cells, to });

  // ---- the neighborhood (east) ----
  const hoodFronts = [...avenues.map((a) => a.y), FRIENDLY_ROW];
  for (let i = 0; i < perStreet * HOOD_STREETS.length; i++) {
    const front = hoodFronts[i % HOOD_STREETS.length]!;
    const left = lotsLeft + Math.floor(i / HOOD_STREETS.length) * LOT_W;
    const home = homes[i];
    if (!home) {
      // An empty lot: a tree and some flowers.
      put('park-tree', left + 1.6, front - 0.3, 2.6);
      put('place-flowerbed', left + 4.4, front - 0.1, 1.6);
      continue;
    }
    const w = Math.max(3, Math.min(LOT_W - 1, home.w));
    const hx = left + Math.floor((LOT_W - 1 - w) / 2);
    const mine = home.userId === meId;
    const id = mine ? 'house' : `home:${home.userId}`;
    block(hx, front - LOT_DEPTH, w, LOT_DEPTH);
    sprites.push({ key: `lot-${i}`, art: home.art, x: hx, base: front, w, doorId: id });
    const mid = hx + w / 2;
    const cells = [{ x: Math.floor(mid - 1), y: front }, { x: Math.floor(mid), y: front }];
    // The name sign stands at the side of the lot, out from under pets waiting at the door.
    labels.push({ key: `home-${i}`, text: mine ? 'Your home' : home.name, x: left + LOT_W - 0.6, y: front + 0.3, kind: 'home' });
    if (mine) {
      doors.push({ id, kind: 'go', action: 'Go home', to: '/house', cells });
      homeSpot = { x: Math.floor(mid), y: front };
      const sign = left + LOT_W - 1;
      block(sign, front - LOT_DEPTH, 1, LOT_DEPTH);
      sprites.push({ key: 'parking', art: 'town-parking-sign', x: sign, base: front, w: 1, doorId: 'parking' });
      doors.push({ id: 'parking', kind: 'parking', action: hasGarage ? 'Go to your garage' : 'Check your parking spot', to: '/house?room=garage', cells: [{ x: sign, y: front }] });
      parking = { x: sign + 0.5, y: front + 1.6 };
    } else {
      doors.push({ id, kind: 'knock', action: `Knock on ${home.name}'s door`, to: `/park/${home.userId}`, cells });
      put('place-flowerbed', left + LOT_W - 1.3, front - 0.1, 1.2);
    }
  }
  // A little green below Friendly Row.
  for (let x = HOOD_LEFT + 2; x < eastLane - 2; x += 6) {
    put('park-tree', x, 35.4, 2.4);
    put('town-bench', x + 3, 36.6, 2, 0);
  }

  // ---- the beach (bottom left) ----
  const sand: Strip[] = [];
  const water: Strip[] = [];
  for (let x = 0; x < LANES[1]!; x++) {
    const shore = shoreRow(x);
    sand.push({ x, y: OUTSIDE_TOP, w: 1, h: shore - OUTSIDE_TOP, dir: 'down' });
    water.push({ x, y: shore, w: 1, h: MAP_ROWS - shore, dir: 'down' });
    block(x, shore, 1, MAP_ROWS - shore);
  }
  put('beach-palm', 0.6, 27.6, 2.6);
  put('beach-palm', 14.2, 26.4, 2.4);
  put('beach-palm', 15.6, 32.4, 2.6);
  put('beach-umbrella', 5, 29.4, 3);
  put('beach-umbrella', 10.5, 31.4, 3);
  put('beach-sandcastle', 7.6, 26.6, 2);

  // ---- the park (bottom right) ----
  const parkLeft = LANES[1]! + LANE_WIDTH;
  const parkRight = LANES[2]!;
  const paths: Strip[] = [
    { x: parkLeft, y: 33, w: parkRight - parkLeft, h: 1, dir: 'across' },
    { x: 24, y: OUTSIDE_TOP, w: 1, h: MAP_ROWS - OUTSIDE_TOP, dir: 'down' },
  ];
  // The Ferris wheel's ticket deck sits on the path; you board from the cells in front of it.
  const wheelW = FERRIS.size + 0.6;
  sprites.push({ key: 'ferris-stand', art: 'ferris-stand', x: FERRIS.x - wheelW / 2, base: FERRIS.base, w: wheelW, doorId: 'ferris' });
  block(FERRIS.x - 3, FERRIS.base - 2, 6, 2);
  use('ferris', 'wheel', 'Ride the Ferris wheel', [{ x: FERRIS.x - 1, y: FERRIS.base }, { x: FERRIS.x, y: FERRIS.base }]);

  put('park-friend-board', 20.6, 27, 2.4, 1, 'friend-board');
  use('friend-board', 'friends', 'Look at the friend board', [{ x: 21, y: 27 }, { x: 22, y: 27 }]);
  // The easel stands below the path, in front of the Ferris wheel instead of behind it.
  put('park-easel', 28.6, 35.8, 1.8, 1, 'easel');
  use('easel', 'easel', 'Paint at the easel', [{ x: 28, y: 35 }, { x: 29, y: 35 }]);
  put('town-sports-gate', 20.4, 37, 3, 2, 'sports');
  use('sports', 'go', 'Play soccer', [{ x: 21, y: 37 }, { x: 22, y: 37 }], '/games/pet_soccer');
  put('place-fountain', 21.4, 31.2, 2);
  put('town-bench', 25.4, 31.8, 2, 0);
  put('town-bench', 33.6, 35.6, 2, 0);
  put('place-flowerbed', 27.6, 37, 1.6);
  put('place-flowerbed', 29.6, 37, 1.6);
  put('park-tree', 33.4, 27.2, 2.6);
  put('park-tree', 34, 31.4, 2.4);
  put('park-tree', 25.4, 36.6, 2.4);
  const parkSpots: Cell[] = [
    { x: 23, y: 29 }, { x: 25, y: 29 }, { x: 34, y: 29 }, { x: 35, y: 33 }, { x: 23, y: 35 }, { x: 26, y: 27 },
    { x: 31, y: 35 }, { x: 33, y: 37 }, { x: 21, y: 24 }, { x: 26, y: 34 }, { x: 30, y: 34 }, { x: 32, y: 32 },
  ];

  const roads: Strip[] = [];
  const sidewalks: Strip[] = [];
  const street = (x: number, y: number, w: number) => {
    sidewalks.push({ x, y, w, h: 1, dir: 'across' }, { x, y: y + 3, w, h: 1, dir: 'across' });
    roads.push({ x, y: y + 1, w, h: 2, dir: 'across' });
  };
  for (const a of avenues) street(0, a.y, cols);
  street(LANES[2]!, FRIENDLY_ROW, cols - LANES[2]!);
  // The left lane ends at the beach; the middle and right lanes run down past the park; the
  // neighborhood's east lane ends at Friendly Row.
  roads.push({ x: LANES[0]!, y: 0, w: LANE_WIDTH, h: OUTSIDE_TOP, dir: 'down' });
  for (const l of LANES.slice(1)) roads.push({ x: l, y: 0, w: LANE_WIDTH, h: MAP_ROWS, dir: 'down' });
  roads.push({ x: eastLane, y: 0, w: LANE_WIDTH, h: FRIENDLY_ROW + 4, dir: 'down' });

  for (const a of avenues) for (const x of [9, 27]) labels.push({ key: `${a.name}-${x}`, text: a.name, x, y: a.y + 2, kind: 'street' });
  hoodFronts.forEach((y, i) => labels.push({ key: `hood-${i}`, text: HOOD_STREETS[i]!, x: HOOD_LEFT + 4.5, y: y + 2, kind: 'street' }));

  return {
    cols,
    rows: MAP_ROWS,
    roads,
    sidewalks,
    paths,
    sand,
    water,
    labels,
    sprites,
    doors,
    blocked,
    homeSpot,
    parking,
    parkSpots,
    parkCenter: { x: 28.5, y: 33.6 },
  };
}

/** Whether a pet (or a ride on the ground) can be at this point. */
export function isOpen(map: TownMap, x: number, y: number) {
  return x >= 0.3 && y >= 0.3 && x < map.cols - 0.3 && y < map.rows - 0.05 && !map.blocked.has(cellKey(Math.floor(x), Math.floor(y)));
}

/** The door (or other thing to use) whose cells this point is on, if any. */
export function doorAt(map: TownMap, x: number, y: number): Door | null {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  return map.doors.find((d) => d.cells.some((c) => c.x === cx && c.y === cy)) ?? null;
}

export function doorById(map: TownMap, id: string) {
  return map.doors.find((d) => d.id === id) ?? null;
}

/** Where to stand when coming back out of a place: in front of its door (the park: its middle). */
export function outsideDoor(map: TownMap, id: string): { x: number; y: number } | null {
  if (id === 'park') return map.parkCenter;
  const door = doorById(map, id);
  const c = door?.cells.at(-1);
  return c ? { x: c.x + 0.5, y: c.y + 0.75 } : null;
}

/** The Ferris wheel's angle (radians) right now. Everyone uses the clock, so everyone sees the same turn. */
export const ferrisAngle = (now: number) => ((now % FERRIS.turnMs) / FERRIS.turnMs) * Math.PI * 2;

/** The seat closest to the bottom right now (the one you can get into). */
export function bottomSeat(now: number) {
  const a = ferrisAngle(now);
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < FERRIS.seats; i++) {
    const t = a + (i * Math.PI * 2) / FERRIS.seats;
    // Screen y grows downward, so "bottom" is angle π/2.
    const d = Math.abs(Math.atan2(Math.sin(t - Math.PI / 2), Math.cos(t - Math.PI / 2)));
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
