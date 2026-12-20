// How the farm level is drawn: fences, buildings (in layers, so Puffhens can walk between the
// back fence and the front one), the garden rows, and the meadow outside the fence. Everything is
// absolutely positioned in farm pixels; `z` is the y of the thing's feet, so lower things are
// drawn in front.
import type { CSSProperties, ReactNode } from 'react';
import { FARM_CELL as C } from '@kk/shared';

const INK = '#3b3450';
const POST = '#E2B47E';
const RAIL = '#C9925E';
export const POST_H = 34;
const POST_GAP = 44;

export interface Px {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const toPx = (r: { x: number; y: number; w: number; h: number }): Px => ({ x: r.x * C, y: r.y * C, w: r.w * C, h: r.h * C });

export interface Layer {
  key: string;
  z: number;
  node: ReactNode;
}

const abs = (x: number, y: number, w: number, h: number, z: number, extra?: CSSProperties): CSSProperties => ({
  position: 'absolute',
  left: x,
  top: y,
  width: w,
  height: h,
  zIndex: Math.round(z),
  ...extra,
});

function post(x: number, y: number, key: string) {
  return <path key={key} d={`M${x - 5} ${y} V${y - POST_H + 6} L${x} ${y - POST_H} L${x + 5} ${y - POST_H + 6} V${y} Z`} fill={POST} stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />;
}

/** Posts from a to b (inclusive), about POST_GAP apart. */
function spots(a: number, b: number) {
  const n = Math.max(1, Math.round((b - a) / POST_GAP));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

/** A straight fence across (the back or front edge), with its feet on y. Skips posts in `gaps`. */
export function hFence(x1: number, x2: number, y: number, key: string, gaps: [number, number][] = []): ReactNode[] {
  const out: ReactNode[] = [];
  const pieces: [number, number][] = [];
  let start = x1;
  for (const [g1, g2] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (g1 > start) pieces.push([start, g1]);
    start = Math.max(start, g2);
  }
  if (x2 > start) pieces.push([start, x2]);
  pieces.forEach(([a, b], i) => {
    out.push(<rect key={`${key}r${i}a`} x={a} y={y - 26} width={b - a} height={6} rx={2} fill={RAIL} stroke={INK} strokeWidth="2" />);
    out.push(<rect key={`${key}r${i}b`} x={a} y={y - 14} width={b - a} height={6} rx={2} fill={RAIL} stroke={INK} strokeWidth="2" />);
    spots(a, b).forEach((px, j) => out.push(post(px, y, `${key}p${i}-${j}`)));
  });
  return out;
}

/** A fence running away from you (a side edge): a rail along the posts. Skips posts in `gaps`. */
export function vFence(x: number, y1: number, y2: number, key: string, gaps: [number, number][] = []): ReactNode[] {
  const out: ReactNode[] = [];
  const pieces: [number, number][] = [];
  let start = y1;
  for (const [g1, g2] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (g1 > start) pieces.push([start, g1]);
    start = Math.max(start, g2);
  }
  if (y2 > start) pieces.push([start, y2]);
  pieces.forEach(([a, b], i) => {
    out.push(<rect key={`${key}r${i}`} x={x - 3} y={a - 24} width={6} height={b - a} rx={2} fill={RAIL} stroke={INK} strokeWidth="2" />);
    spots(a, b).forEach((py, j) => out.push(post(x, py, `${key}p${i}-${j}`)));
  });
  return out;
}

/** An SVG layer covering `r` (plus room above for the posts). */
export function svgLayer(key: string, r: Px, z: number, children: ReactNode): Layer {
  const pad = POST_H + 4;
  return {
    key,
    z,
    node: (
      <svg key={key} style={abs(r.x - 8, r.y - pad, r.w + 16, r.h + pad + 8, z, { overflow: 'visible', pointerEvents: 'none' })} viewBox={`${r.x - 8} ${r.y - pad} ${r.w + 16} ${r.h + pad + 8}`}>
        {children}
      </svg>
    ),
  };
}

/** A picture whose anchor point (ax, ay in its own pixels) stands at (x, y). */
export function sprite(key: string, src: string, s: { w: number; h: number; ax: number; ay: number }, x: number, y: number, scale: number, z: number, extra?: CSSProperties): Layer {
  return {
    key,
    z,
    node: <img key={key} src={src} alt="" draggable={false} style={abs(x - s.ax * scale, y - s.ay * scale, s.w * scale, s.h * scale, z, { pointerEvents: 'none', ...extra })} />,
  };
}

/** Pictures used for things you can build (world map art and farm SVGs), in their own pixels. */
export const BUILD_ART: Record<string, { src: string; w: number; h: number; ax: number; ay: number; scale: number }> = {
  windmill: { src: '/assets/world/sprites/windmill.webp', w: 254, h: 288, ax: 127, ay: 260, scale: 0.85 },
  apple_tree: { src: '/assets/world/sprites/tree-apple.webp', w: 114, h: 142, ax: 57, ay: 114, scale: 1.1 },
  beehives: { src: '/assets/world/sprites/beehives.webp', w: 136, h: 90, ax: 68, ay: 62, scale: 0.95 },
  scarecrow: { src: '/assets/ui/farm-scarecrow.svg', w: 100, h: 140, ax: 50, ay: 134, scale: 0.85 },
  hay_bales: { src: '/assets/ui/farm-hay-bales.svg', w: 150, h: 96, ax: 75, ay: 90, scale: 0.85 },
  water_trough: { src: '/assets/ui/farm-water-trough.svg', w: 150, h: 80, ax: 75, ay: 76, scale: 0.85 },
  // Homes: the art at the back of the yard.
  pen: { src: '/assets/world/sprites/hen-house.webp', w: 184, h: 164, ax: 92, ay: 136, scale: 0.72 },
  barn: { src: '/assets/world/sprites/barn.webp', w: 320, h: 270, ax: 160, ay: 242, scale: 1.25 },
};

/** Where a home's Puffhens walk, in farm px. */
export function yardOf(kind: string, r: Px): Px {
  const top = kind === 'barn' ? r.y + 200 : r.y + 92;
  return { x: r.x + 26, y: top, w: r.w - 52, h: r.y + r.h - 12 - top };
}

/** Layers for one thing built on the farm. */
export function buildingLayers(id: string, kind: string, r: Px, opts: { ghost?: boolean } = {}): Layer[] {
  const art = BUILD_ART[kind];
  const ghost = opts.ghost ? { opacity: 0.6 } : undefined;
  if (kind === 'pen' || kind === 'barn') {
    const yardTop = kind === 'barn' ? r.y + 170 : r.y;
    const yard: Px = { x: r.x, y: yardTop, w: r.w, h: r.y + r.h - yardTop };
    const floor: Layer = {
      key: `${id}-floor`,
      z: 2,
      node: <div key={`${id}-floor`} className="farmlv__yard" style={abs(yard.x + 4, yard.y + 4, yard.w - 8, yard.h - 8, 2, ghost)} />,
    };
    const back = svgLayer(
      `${id}-back`,
      yard,
      yard.y,
      <g opacity={opts.ghost ? 0.6 : 1}>
        {kind === 'pen' && hFence(yard.x, yard.x + yard.w, yard.y + 4, `${id}b`)}
        {vFence(yard.x, yard.y + 4, yard.y + yard.h, `${id}l`)}
        {vFence(yard.x + yard.w, yard.y + 4, yard.y + yard.h, `${id}r`)}
      </g>,
    );
    const front = svgLayer(`${id}-front`, yard, yard.y + yard.h, <g opacity={opts.ghost ? 0.6 : 1}>{hFence(yard.x, yard.x + yard.w, yard.y + yard.h, `${id}f`)}</g>);
    const house =
      kind === 'barn'
        ? sprite(`${id}-art`, art!.src, art!, r.x + r.w / 2 + 6, r.y + 176, art!.scale, r.y + 176, ghost)
        : sprite(`${id}-art`, art!.src, art!, r.x + r.w - 72, r.y + 66, art!.scale, r.y + 66, ghost);
    return [floor, back, house, front];
  }
  if (!art) return [];
  const footY = r.y + r.h - 6;
  return [sprite(`${id}-art`, art.src, art, r.x + r.w / 2, footY, art.scale, footY, ghost)];
}

/** A little plant, drawn bigger as the row grows. */
export function Plant({ stage, color }: { stage: number; color: string }) {
  const s = 0.45 + stage * 0.55;
  return (
    <svg className="farm-plant" viewBox="0 0 40 40" style={{ transform: `scale(${s})` }} aria-hidden="true">
      <path d="M20 38 V20" stroke="#3F9A53" strokeWidth="3" strokeLinecap="round" />
      <path d="M20 26 C10 24 8 16 10 12 C16 13 20 18 20 26 Z" fill="#4DAF60" stroke="#2a2350" strokeWidth="1.4" />
      <path d="M20 22 C30 20 32 12 30 8 C24 9 20 14 20 22 Z" fill="#4DAF60" stroke="#2a2350" strokeWidth="1.4" />
      {stage > 0.6 && <circle cx="20" cy="14" r="5" fill={color} stroke="#2a2350" strokeWidth="1.4" />}
    </svg>
  );
}

const MEADOW = ['tree', 'pine', 'tree-blossom', 'bush', 'tree-gold', 'flowers', 'pine', 'bush', 'tree-apple', 'flowers'];
const MEADOW_ART: Record<string, { w: number; h: number; ax: number; ay: number }> = {
  tree: { w: 114, h: 142, ax: 57, ay: 114 },
  'tree-blossom': { w: 114, h: 142, ax: 57, ay: 114 },
  'tree-gold': { w: 114, h: 142, ax: 57, ay: 114 },
  'tree-apple': { w: 114, h: 142, ax: 57, ay: 114 },
  pine: { w: 108, h: 148, ax: 54, ay: 120 },
  bush: { w: 58, h: 56, ax: 29, ay: 28 },
  flowers: { w: 60, h: 54, ax: 30, ay: 26 },
};

/** Trees and bushes in the meadow around the fence (never on the path out of the gate). */
export function meadowLayers(land: { w: number; h: number }, gateY: number): Layer[] {
  const W = land.w * C;
  const H = land.h * C;
  const out: Layer[] = [];
  let n = 0;
  const put = (x: number, y: number) => {
    const name = MEADOW[n % MEADOW.length]!;
    const art = MEADOW_ART[name]!;
    const jitter = ((n * 37) % 23) - 11;
    out.push(sprite(`m${n}`, `/assets/world/sprites/${name}.webp`, art, x + jitter, y + (((n * 53) % 17) - 8), 1, y));
    n++;
  };
  for (let x = -C * 2; x <= W + C * 2; x += 150) put(x, -C * 1.3);
  for (let x = -C * 2; x <= W + C * 2; x += 150) put(x, H + C * 2.6);
  for (let y = C; y <= H + C; y += 150) put(W + C * 2, y);
  for (let y = C; y <= H + C; y += 150) if (Math.abs(y - gateY) > C * 2.5) put(-C * 2.2, y);
  return out;
}
