// The big world map (test page for now; the grid town is still the real one). Its data comes
// from public/assets/world/world.json, made by scripts/import-world-map.py from the map art.
// Coordinates are world pixels; a sprite's x,y is where it touches the ground (bottom centre).
import { useQuery } from '@tanstack/react-query';

export const WORLD_BASE = '/assets/world';

export interface SpriteInfo {
  w: number;
  h: number;
  /** Where the sprite touches the ground, in its own pixels. */
  ax: number;
  ay: number;
  /** Measured from the picture: its base's [left, right] (from the anchor) and its height above the ground. */
  foot?: [number, number, number] | null;
  /** A picture that isn't one of the imported map sprites (a building the game added). */
  src?: string;
}

export interface WorldObject {
  id: string;
  x: number;
  y: number;
  zone?: string;
  name?: string;
  w?: number;
  h?: number;
}

export interface WorldData {
  size: [number, number];
  tile: number;
  rows: number;
  cols: number;
  zones: { name: string; x: number; y: number }[];
  sprites: Record<string, SpriteInfo>;
  objects: WorldObject[];
  scenery: [string, number, number, number][];
  water: [number, number][][];
  rivers: [number, number][][];
  riverWidth: number;
  bridges: [number, number][];
}

export function useWorldData() {
  return useQuery({
    queryKey: ['world-data'],
    queryFn: async () => {
      const res = await fetch(`${WORLD_BASE}/world.json`);
      if (!res.ok) throw new Error("Couldn't load the world map.");
      return (await res.json()) as WorldData;
    },
    staleTime: Infinity,
  });
}

/** What walking up to something does. */
export type WorldAction =
  | { kind: 'place'; placeId: string }
  | { kind: 'link'; to: string; label: string }
  | { kind: 'friends' }
  | { kind: 'wheel' }
  | { kind: 'farms' }
  | { kind: 'easel' }
  | { kind: 'soon'; text: string };

/** Buildings that already have insides in the game: object id -> place id (town/places.ts). */
export const PLACES: Record<string, string> = {
  ride: 'ride_shop',
  post: 'post_office',
  treat: 'treats',
  nook: 'furniture',
  thread: 'clothes',
  clinic: 'doctor',
  arcade: 'arcade',
  job: 'job_office',
  realestate: 'real_estate',
  adoption: 'adoption',
  pizza: 'pizza',
  fizz: 'soda',
};

/** Names for the new buildings (no insides yet). */
const NEW_PLACES: Record<string, string> = {
  police: 'Police Station',
  library: 'Library',
  'town-hall': 'Town Hall',
  'cocoa-cabin': 'Cocoa Cabin',
  observatory: 'Observatory',
  'hot-spring': 'Hot Spring',
  ranger: 'Ranger Station',
  treehouse: 'Treehouse',
  mushroom: 'Mushroom House',
  'bait-tackle': 'Bait & Tackle',
  'ice-cream': 'Scoops ice cream cart',
  lighthouse: 'Lighthouse',
  'gem-mine': 'Gem Mine',
  'trading-post': 'Trading Post',
  'fossil-dig': 'Fossil Dig',
  'farm-stand': 'Farm Stand',
  'hen-house': 'Hen House',
  barn: 'Barn',
  greenhouse: 'Greenhouse',
  ranch: 'Ranch',
  windmill: 'Windmill',
  carousel: 'Carousel',
  'ferris-wheel': 'Ferris Wheel',
  bandstand: 'Bandstand',
  balloon: 'Hot Air Balloon',
};

/** Maple Hollow's lots: each one holds a player's home (or a for-sale sign). Drawn by the page. */
const LOT_IDS = new Set(['house', 'court', 'townhouses', 'plot-sign']);
const isLot = (o: WorldObject) => o.zone === 'Maple Hollow' && LOT_IDS.has(o.id);

/** What an object does when you walk up to it, or null for scenery. */
export function actionOf(o: WorldObject): WorldAction | null {
  if (PLACES[o.id]) return { kind: 'place', placeId: PLACES[o.id]! };
  if (o.id === 'farm-gate') return { kind: 'farms' };
  if (o.id === 'fashion') return { kind: 'link', to: '/fashion', label: 'Go inside the Fashion Show' };
  if (o.id === 'surf-shack') return { kind: 'link', to: '/games/wave_rider', label: 'Surf at the Surf Shack' };
  if (o.id === 'lodge') return { kind: 'link', to: '/games/snowy_slopes', label: 'Hit the slopes at the Ski Lodge' };
  if (o.id === 'sports-arch') return { kind: 'link', to: '/games/pet_soccer', label: 'Play soccer' };
  if (o.id === 'easel') return { kind: 'easel' };
  if (o.id === 'board') return { kind: 'friends' };
  if (o.id === 'ferris-wheel') return { kind: 'wheel' };
  if (isLot(o)) return null; // the page handles home lots
  if (NEW_PLACES[o.id]) return { kind: 'soon', text: `The ${NEW_PLACES[o.id]} is coming soon!` };
  return null;
}

export const newPlaceName = (id: string) => NEW_PLACES[id];

/** Things you can't walk through: each building and prop's base. A pet's feet are one point, so
 * the base is widened by half a pet, so its body never pokes into a wall. How far back the solid
 * part reaches goes with how wide the base is (a fountain or a shop is as deep as it is wide,
 * roughly; a tree is only its trunk), so you can walk behind something but never stand inside it. */
const CRITTER_SPRITES = new Set(['sheep']);
const SOLID_MIN_BASE = 30;
export const PET_HALF_WIDTH = 24;
const NOT_SOLID = new Set(['umbrella', 'sandcastle', 'fossil-dig', 'flowers']);
export const solidDepth = (baseWidth: number) => Math.max(20, Math.min(130, baseWidth * 0.45));

export interface Footprint {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const BUCKET = 512;

export interface Drawable {
  sprite: string;
  x: number;
  y: number;
  scale: number;
  /** Index into world.objects, for buildings and props (not scenery). */
  object?: number;
}

/** Everything the page needs, worked out once: a grid of drawables for fast "what's on screen". */
/** Buildings the game adds to the imported map (kept here so re-importing the map keeps them). */
const EXTRA_SPRITES: Record<string, SpriteInfo> = {
  fashion: { w: 280, h: 224, ax: 140, ay: 220, foot: [-128, 128, 214], src: '/assets/ui/world-fashion.svg' },
  'farm-gate': { w: 310, h: 220, ax: 155, ay: 215, foot: [-145, 145, 194], src: '/assets/ui/world-farm-gate.svg' },
};
const EXTRA_OBJECTS: WorldObject[] = [
  { id: 'fashion', x: 7760, y: 3582, zone: 'Town Square', name: 'Fashion Show' },
  { id: 'farm-gate', x: 9640, y: 1128, zone: 'Sunny Acres', name: 'Farm Fields' },
];

/** The picture for a sprite id. */
export const spriteUrl = (data: WorldData, id: string) => data.sprites[id]?.src ?? `${WORLD_BASE}/sprites/${id}.webp`;

export function prepareWorld(data: WorldData) {
  Object.assign(data.sprites, EXTRA_SPRITES);
  for (const o of EXTRA_OBJECTS) if (!data.objects.some((x) => x.id === o.id)) data.objects.push(o);
  const [W, H] = data.size;
  const cols = Math.ceil(W / BUCKET);
  const rows = Math.ceil(H / BUCKET);
  const buckets: Drawable[][] = Array.from({ length: cols * rows }, () => []);
  const add = (d: Drawable) => {
    const c = Math.max(0, Math.min(cols - 1, Math.floor(d.x / BUCKET)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor(d.y / BUCKET)));
    buckets[r * cols + c]!.push(d);
  };
  /** The map's farm animals are drawn by the page as KKritters' own Puffhens. */
  const critters: { x: number; y: number }[] = [];
  for (const [sprite, x, y, scale] of data.scenery) {
    if (CRITTER_SPRITES.has(sprite)) critters.push({ x, y });
    else if (EXTRA_OBJECTS.some((o) => Math.abs(x - o.x) < EXTRA_SPRITES[o.id]!.w / 2 + 30 && y > o.y - 120 && y < o.y + 60)) continue;
    else if (data.sprites[sprite]) add({ sprite, x, y, scale });
  }
  const footprints: Footprint[] = [];
  const lots: { x: number; y: number }[] = [];
  data.objects.forEach((o, i) => {
    if (o.id.startsWith('npc:')) return;
    if (isLot(o)) {
      lots.push({ x: o.x, y: o.y });
      return;
    }
    const s = data.sprites[o.id];
    if (!s) return;
    add({ sprite: o.id, x: o.x, y: o.y, scale: 1, object: i });
    const [left, right] = s.foot ?? [-(s.w - 24) / 2, (s.w - 24) / 2];
    if (right - left >= SOLID_MIN_BASE && !NOT_SOLID.has(o.id)) {
      footprints.push({ x1: o.x + left - PET_HALF_WIDTH, x2: o.x + right + PET_HALF_WIDTH, y1: o.y - solidDepth(right - left), y2: o.y - 2 });
    }
  });

  /** Drawables whose ground point is near the view (tall sprites reach up into it from below). */
  const visible = (x1: number, y1: number, x2: number, y2: number) => {
    const out: Drawable[] = [];
    const c1 = Math.max(0, Math.floor((x1 - 300) / BUCKET));
    const c2 = Math.min(cols - 1, Math.floor((x2 + 300) / BUCKET));
    const r1 = Math.max(0, Math.floor((y1 - 100) / BUCKET));
    const r2 = Math.min(rows - 1, Math.floor((y2 + 600) / BUCKET));
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(...buckets[r * cols + c]!);
    return out;
  };

  const nearBridge = (x: number, y: number) => data.bridges.some(([bx, by]) => (bx - x) ** 2 + (by - y) ** 2 < 120 * 120);
  const half = data.riverWidth / 2 + 6;
  /** Homes on the lots change with who lives there, so the page sets their footprints. */
  let homeFootprints: Footprint[] = [];
  const inBounds = (x: number, y: number) => x >= 20 && y >= 40 && x <= W - 20 && y <= H - 10;
  /** Can a pet stand here? */
  const walkable = (x: number, y: number) => {
    if (!inBounds(x, y)) return false;
    for (const f of footprints) if (x > f.x1 && x < f.x2 && y > f.y1 && y < f.y2) return false;
    for (const f of homeFootprints) if (x > f.x1 && x < f.x2 && y > f.y1 && y < f.y2) return false;
    for (const poly of data.water) if (inPolygon(x, y, poly)) return false;
    if (!nearBridge(x, y)) for (const line of data.rivers) if (nearLine(x, y, line, half)) return false;
    return true;
  };

  // ---- the sea at Shell Bay (the biggest water): sea pets can swim in it ----
  const polyArea = (p: [number, number][]) => Math.abs(p.reduce((a, [x, y], i) => a + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y, 0)) / 2;
  const sea = [...data.water].sort((a, b) => polyArea(b) - polyArea(a))[0] ?? [];
  /** Is this spot out in the sea (and on the map)? */
  const inSea = (x: number, y: number) => inBounds(x, y) && inPolygon(x, y, sea);
  /** Where "go home" puts a sea pet: in the water off the surf shack. And the sand beside it. */
  const shack = data.objects.find((o) => o.id === 'surf-shack') ?? { x: 1330, y: 6080 };
  const nearest = (ok: (x: number, y: number) => boolean) => {
    for (let r = 0; r < 1500; r += 20) {
      for (let a = 0; a < 24; a++) {
        const x = shack.x + Math.cos((a / 24) * Math.PI * 2) * r;
        const y = shack.y + 60 + Math.sin((a / 24) * Math.PI * 2) * r;
        if (ok(x, y)) return { x, y };
      }
    }
    return { x: shack.x, y: shack.y + 60 };
  };
  const shore = nearest(inSea);
  const seaSpot = { x: shore.x, y: shore.y + 90 };
  const beachSpot = nearest(walkable);

  /** The zone you're in: the one whose sign is closest. */
  const zoneAt = (x: number, y: number) => {
    let best = data.zones[0]!;
    let bestD = Infinity;
    for (const z of data.zones) {
      const d = (z.x - x) ** 2 + (z.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = z;
      }
    }
    return best.name;
  };

  /** The existing place whose door you're standing at, if any (Pizza Delivery's targets). */
  const placeObjects = data.objects.flatMap((o) => (PLACES[o.id] && data.sprites[o.id] ? [{ o, placeId: PLACES[o.id]!, w: data.sprites[o.id]!.w - 24 }] : []));
  const placeDoorAt = (x: number, y: number) => placeObjects.find((p) => nearDoor(p.o, p.w, x, y))?.placeId ?? null;
  const placeSpot = (placeId: string) => placeObjects.find((p) => p.placeId === placeId)?.o ?? null;

  const wheelObject = data.objects.find((o) => o.id === 'ferris-wheel');
  const ferris = wheelObject ? { x: wheelObject.x, y: wheelObject.y, hubX: wheelObject.x, hubY: wheelObject.y - FERRIS_HUB_ABOVE, radius: FERRIS_RADIUS } : null;

  return {
    data,
    width: W,
    height: H,
    visible,
    walkable,
    inBounds,
    inSea,
    seaSpot: inSea(seaSpot.x, seaSpot.y) ? seaSpot : shore,
    beachSpot,
    zoneAt,
    footprints,
    lots,
    critters,
    ferris,
    placeDoorAt,
    placeSpot,
    setHomeFootprints: (f: Footprint[]) => (homeFootprints = f),
  };
}

/** The Ferris wheel picture's hub is this far above its base, and the seats hang this far out. */
const FERRIS_HUB_ABOVE = 252;
const FERRIS_RADIUS = 198;

/** Standing in front of a building's door (w = its width). */
export const nearDoor = (o: { x: number; y: number }, w: number, x: number, y: number) =>
  Math.abs(x - o.x) < Math.max(70, w * 0.4) && y - o.y > -12 && y - o.y < 110;

export type PreparedWorld = ReturnType<typeof prepareWorld>;

export function inPolygon(x: number, y: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function nearLine(x: number, y: number, line: [number, number][], dist: number) {
  const d2 = dist * dist;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!;
    const [bx, by] = line[i]!;
    if (Math.min(ax, bx) - dist > x || Math.max(ax, bx) + dist < x || Math.min(ay, by) - dist > y || Math.max(ay, by) + dist < y) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if ((ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2 < d2) return true;
  }
  return false;
}
