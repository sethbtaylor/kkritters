// Tops are built from each pet's own body, not pasted on as a picture.
//
// Every species SVG tags its parts (kk-torso, kk-arm-l / kk-arm-r, kk-feet, kk-head, kk-body-mark) and marks
// where clothes go (kk-top: between the body and the arms; kk-back: behind everything).
// scripts/build-fit.mjs measures those parts into public/assets/sprites/fit.json. A top is a
// description (colors, pattern, sleeves, details: TopDef in the sprite manifest); this file turns
// it into SVG shapes cut from that pet's torso and arms and slots them into its picture:
//
//   back (capes, wings) > tail > body > shirt torso (+ skirt) > feet > arms + sleeves > head
//
// The shirt torso is the torso's outline pushed out a little (so it covers the body's own outline),
// cut at the neck and hem. Each sleeve is the arm's own shape cut across the arm at the cuff, and
// lives in the same group as its arm so it moves with it. Patterns and details are laid out on the
// torso in (u, v): u runs -1..1 from the left edge to the right edge, v runs 0..1 from the neck to
// the hem, and lines of equal v bow down a little in the middle so stripes wrap around the belly.

const INK = '#2a2350';
/** How far the shirt sits outside the body's outline, so no fur peeks out at the edges. */
const OUTSET = 1.6;
/** Rounded corners where the sides meet the hem. */
const CORNER = 5;

export interface ArmFit {
  d: string;
  stroke: number;
  shoulder: [number, number];
  hand: [number, number];
  /** Drawn behind the body (flippers, fins). */
  behind: boolean;
}

export interface PetFit {
  stroke: number;
  torso: { d: string; top: number; bottom: number; edges: [number, number, number][] };
  chin: [number, number][] | null;
  neckline: { y: number; dip: number } | null;
  hem: { y: number; sag: number };
  feetTop: number | null;
  arms: Partial<Record<'l' | 'r', ArmFit>>;
  points: {
    neck: [number, number];
    shoulders: [number, number][];
    wrists: ([number, number] | null)[];
    waist: { y: number; left: number; right: number };
    hips: { y: number; left: number; right: number };
  };
}

type UV = [number, number];

export type TopPattern =
  /** Stripes across the body: [v from, v to, color]. `sleeves` repeats them around the sleeves. */
  | { kind: 'bands'; bands: [number, number, string][]; sleeves?: boolean }
  /** Stripes running down the body, `count` of them, each `width` (in u) wide. */
  | { kind: 'vstripes'; color: string; count: number; width: number; sleeves?: boolean }
  /** Little shapes dotted about. */
  | { kind: 'scatter'; shape: 'star' | 'dot' | 'leaf' | 'flower' | 'snowflake'; color: string; color2?: string; spots: [number, number, number, number?][] }
  /** Plaid lines. */
  | { kind: 'grid'; color: string; rows: number; cols: number }
  /** Puffy quilting lines. */
  | { kind: 'waves'; color: string; rows: number }
  /** Chain mail rings. */
  | { kind: 'mail'; color: string };

export type TopDetail =
  | { kind: 'band'; v0: number; v1: number; color: string }
  | { kind: 'panel'; points: UV[]; color: string; outline?: boolean }
  | { kind: 'line'; from: UV; to: UV; color: string; width: number }
  | { kind: 'buttons'; u: number; vs: number[]; r: number; color: string; outline?: boolean }
  | { kind: 'star'; at: UV; size: number; color: string }
  | { kind: 'bowtie'; at: UV; size: number; color: string }
  | { kind: 'pocket'; at: UV; w: number; h: number; color: string }
  | { kind: 'pizza'; at: UV; size: number }
  | { kind: 'controls'; at: UV }
  | { kind: 'flower'; at: UV; size: number; color: string }
  | { kind: 'buckle'; at: UV; size: number; color: string }
  | { kind: 'zip'; v0: number; v1: number; color: string };

export interface TopDef {
  color: string;
  /** Collar and cuff color (defaults to a darker shade of the top). */
  trim?: string;
  sleeves?: 'short' | 'long' | 'cap' | 'none';
  sleeveColor?: string;
  /** A stripe around the middle of each sleeve. */
  sleeveStripe?: string;
  collar?: 'crew' | 'puff' | 'none';
  pattern?: TopPattern[];
  details?: TopDetail[];
  /** A skirt flaring out from `from` (v), past the hem. */
  skirt?: { from: number; color: string; flare: number; drop: number; frill?: boolean; dots?: string };
  /** Behind the pet: a cape, or wings. */
  back?: { kind: 'cape'; color: string } | { kind: 'wings'; color: string };
}

// ---------------------------------------------------------------------------------------------

const f1 = (n: number) => Math.round(n * 10) / 10;
const pt = (p: [number, number]) => `${f1(p[0])} ${f1(p[1])}`;
const polyPath = (pts: [number, number][], close = true) => `M${pts.map(pt).join(' L')}${close ? ' Z' : ''}`;

function darker(hex: string, k = 0.78) {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.round(((n >> s) & 255) * k).toString(16).padStart(2, '0');
  return `#${c(16)}${c(8)}${c(0)}`;
}

/** Copies of the elements tagged `cls` (a <g> is copied whole). */
function copyTagged(svg: string, cls: string) {
  const out: string[] = [];
  const re = new RegExp(`<(\\w+)[^>]*class="${cls}"[^>]*>`, 'g');
  for (const m of svg.matchAll(re)) {
    if (m[1] === 'g') out.push(svg.slice(m.index!, svg.indexOf('</g>', m.index!) + 4));
    else out.push(m[0]);
  }
  return out.map((s) => s.replace(` class="${cls}"`, '')).join('');
}

/** The torso's width at each height, and the (u, v) layout on it. */
function torsoMap(fit: PetFit) {
  const e = fit.torso.edges;
  const y0 = e[0]![0];
  const edgeAt = (y: number): [number, number] => {
    const i = Math.max(0, Math.min(e.length - 1, y - y0));
    const a = e[Math.floor(i)]!;
    const b = e[Math.ceil(i)]!;
    const t = i - Math.floor(i);
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
  const top = fit.neckline ? fit.neckline.y : y0;
  const hemY = Math.min(fit.hem.y, e[e.length - 1]![0]);
  const visTop = fit.points.neck[1];
  const bow = Math.min(5, (hemY - visTop) * 0.08);
  /** A point on the torso: u across (-1..1), v down (0 = neck, 1 = hem). */
  const P = (u: number, v: number): [number, number] => {
    const y = visTop + v * (hemY - visTop);
    const [l, r] = edgeAt(y);
    const cx = (l + r) / 2;
    return [cx + (u * (r - l)) / 2, y + bow * (1 - Math.min(1, u * u))];
  };
  /** A line of equal v, sampled across (and a bit past) the torso. */
  const across = (v: number, u0 = -1.6, u1 = 1.6) => {
    const pts: [number, number][] = [];
    for (let k = 0; k <= 24; k++) pts.push(P(u0 + ((u1 - u0) * k) / 24, v));
    return pts;
  };
  /** A line of equal u, sampled down (and a bit past) the torso. */
  const down = (u: number, v0 = -0.6, v1 = 1.3) => {
    const pts: [number, number][] = [];
    for (let k = 0; k <= 24; k++) pts.push(P(u, v0 + ((v1 - v0) * k) / 24));
    return pts;
  };
  /** A polygon given in (u, v), with its edges bent to follow the torso. */
  const uvPoly = (corners: UV[]) => {
    const pts: [number, number][] = [];
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]!;
      for (let k = 0; k < 8; k++) pts.push(P(a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8));
    });
    return polyPath(pts);
  };
  return { edgeAt, top, hemY, visTop, P, across, down, uvPoly };
}

/** The shirt's outline: the torso pushed out a little, from the neck down to a curved hem. */
function shirtOutline(fit: PetFit, m: ReturnType<typeof torsoMap>) {
  const { edgeAt, top, hemY } = m;
  const sag = fit.hem.sag;
  const [lt, rt] = edgeAt(top);
  const [lh, rh] = edgeAt(hemY);
  const xL = lh - OUTSET;
  const xR = rh + OUTSET;
  const hem = (t: number): [number, number] => [xR + (xL - xR) * t, hemY + 4 * sag * t * (1 - t)];
  const tc = Math.min(0.2, CORNER / Math.max(1, xR - xL));
  let d = `M${pt([lt - OUTSET, top])}`;
  d += fit.neckline ? ` Q${pt([100, top + fit.neckline.dip * 2])} ${pt([rt + OUTSET, top])}` : ` L${pt([rt + OUTSET, top])}`;
  for (let y = top + 2; y < hemY - CORNER; y += 2) d += ` L${pt([edgeAt(y)[1] + OUTSET, y])}`;
  d += ` L${pt([edgeAt(hemY - CORNER)[1] + OUTSET, hemY - CORNER])} Q${pt([xR, hemY])} ${pt(hem(tc))}`;
  for (let k = 1; k < 12; k++) d += ` L${pt(hem(tc + ((1 - 2 * tc) * k) / 12))}`;
  d += ` L${pt(hem(1 - tc))} Q${pt([xL, hemY])} ${pt([edgeAt(hemY - CORNER)[0] - OUTSET, hemY - CORNER])}`;
  for (let y = hemY - CORNER - 2; y > top + 1; y -= 2) d += ` L${pt([edgeAt(y)[0] - OUTSET, y])}`;
  return { d: `${d} Z`, hem, xL, xR };
}

function star(cx: number, cy: number, r: number, color: string, stroke = 1.8) {
  const pts: [number, number][] = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 ? r * 0.45 : r;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return `<path d="${polyPath(pts)}" fill="${color}" stroke="${INK}" stroke-width="${stroke}" stroke-linejoin="round"/>`;
}

function scatterShape(shape: string, x: number, y: number, s: number, rot: number, color: string, color2?: string) {
  switch (shape) {
    case 'star':
      return star(x, y, s, color, 1.4);
    case 'dot':
      return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s)}" fill="${color}"/>`;
    case 'leaf':
      return `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(s)}" ry="${f1(s * 0.45)}" fill="${color}" transform="rotate(${rot} ${f1(x)} ${f1(y)})"/>`;
    case 'flower': {
      let out = '';
      for (let k = 0; k < 5; k++) {
        const a = (k * 2 * Math.PI) / 5 + (rot * Math.PI) / 180;
        out += `<circle cx="${f1(x + Math.cos(a) * s * 0.55)}" cy="${f1(y + Math.sin(a) * s * 0.55)}" r="${f1(s * 0.45)}" fill="${color}"/>`;
      }
      return `${out}<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s * 0.32)}" fill="${color2 ?? '#FFD23F'}"/>`;
    }
    case 'snowflake': {
      let d = '';
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 2;
        d += `M${pt([x - Math.cos(a) * s, y - Math.sin(a) * s])} L${pt([x + Math.cos(a) * s, y + Math.sin(a) * s])} `;
      }
      return `<path d="${d}" stroke="${color}" stroke-width="${f1(Math.max(1.4, s * 0.22))}" stroke-linecap="round" fill="none"/>`;
    }
  }
  return '';
}

function patternSvg(p: TopPattern, m: ReturnType<typeof torsoMap>): string {
  switch (p.kind) {
    case 'bands':
      return p.bands.map(([v0, v1, color]) => `<path d="${polyPath([...m.across(v0), ...m.across(v1).reverse()])}" fill="${color}"/>`).join('');
    case 'vstripes': {
      let out = '';
      for (let k = 0; k < p.count; k++) {
        const uc = -1 + ((k + 0.5) * 2) / p.count;
        out += `<path d="${polyPath([...m.down(uc - p.width / 2), ...m.down(uc + p.width / 2).reverse()])}" fill="${p.color}"/>`;
      }
      return out;
    }
    case 'scatter':
      return p.spots.map(([u, v, s, rot]) => scatterShape(p.shape, ...m.P(u, v), s, rot ?? 0, p.color, p.color2)).join('');
    case 'grid': {
      let d = '';
      for (let k = 0; k <= p.rows; k++) d += `${polyPath(m.across(-0.4 + (k * 1.6) / p.rows), false)} `;
      for (let k = 0; k <= p.cols; k++) d += `${polyPath(m.down(-1.2 + (k * 2.4) / p.cols), false)} `;
      return `<path d="${d}" fill="none" stroke="${p.color}" stroke-width="2.2"/>`;
    }
    case 'waves': {
      let d = '';
      for (let k = 1; k <= p.rows; k++) {
        const pts = m.across(-0.15 + (k * 1.2) / (p.rows + 0.5)).map(([x, y], i) => [x, y + (i % 2 ? 1.6 : -1.6)] as [number, number]);
        d += `${polyPath(pts, false)} `;
      }
      return `<path d="${d}" fill="none" stroke="${p.color}" stroke-width="2.2" stroke-linejoin="round"/>`;
    }
    case 'mail': {
      let out = '';
      for (let y = m.top - 4, row = 0; y < m.hemY + 10; y += 5, row++) {
        for (let x = 30 + (row % 2) * 3; x < 170; x += 6) out += `<circle cx="${x}" cy="${y}" r="2.1"/>`;
      }
      return `<g fill="none" stroke="${p.color}" stroke-width="1.3">${out}</g>`;
    }
  }
}

function detailSvg(d: TopDetail, m: ReturnType<typeof torsoMap>): string {
  switch (d.kind) {
    case 'band': {
      const a = m.across(d.v0);
      const b = m.across(d.v1);
      return `<path d="${polyPath([...a, ...b.slice().reverse()])}" fill="${d.color}"/><path d="${polyPath(a, false)} ${polyPath(b, false)}" fill="none" stroke="${INK}" stroke-width="2.4"/>`;
    }
    case 'panel':
      return `<path d="${m.uvPoly(d.points)}" fill="${d.color}"${d.outline === false ? '' : ` stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"`}/>`;
    case 'line': {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 12; k++) pts.push(m.P(d.from[0] + ((d.to[0] - d.from[0]) * k) / 12, d.from[1] + ((d.to[1] - d.from[1]) * k) / 12));
      return `<path d="${polyPath(pts, false)}" fill="none" stroke="${d.color}" stroke-width="${d.width}" stroke-linecap="round"/>`;
    }
    case 'buttons':
      return d.vs
        .map((v) => {
          const [x, y] = m.P(d.u, v);
          return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${d.r}" fill="${d.color}"${d.outline ? ` stroke="${INK}" stroke-width="1.6"` : ''}/>`;
        })
        .join('');
    case 'star':
      return star(...m.P(...d.at), d.size, d.color);
    case 'bowtie': {
      const [x, y] = m.P(...d.at);
      const s = d.size;
      return `<path d="M${x} ${y} L${f1(x - s)} ${f1(y - s * 0.6)} L${f1(x - s)} ${f1(y + s * 0.6)} Z M${x} ${y} L${f1(x + s)} ${f1(y - s * 0.6)} L${f1(x + s)} ${f1(y + s * 0.6)} Z" fill="${d.color}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s * 0.32)}" fill="${d.color}" stroke="${INK}" stroke-width="1.6"/>`;
    }
    case 'pocket': {
      const [x, y] = m.P(...d.at);
      return `<rect x="${f1(x - d.w / 2)}" y="${f1(y - d.h / 2)}" width="${d.w}" height="${d.h}" rx="2.5" fill="${d.color}" stroke="${INK}" stroke-width="2"/>`;
    }
    case 'pizza': {
      const [x, y] = m.P(...d.at);
      const s = d.size;
      return `<path d="M${f1(x - s)} ${f1(y - s * 0.6)} L${f1(x + s)} ${f1(y - s * 0.6)} L${f1(x)} ${f1(y + s * 0.8)} Z" fill="#FFD23F" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="${f1(x - s * 0.3)}" cy="${f1(y - s * 0.25)}" r="${f1(s * 0.18)}" fill="#C2362B"/><circle cx="${f1(x + s * 0.3)}" cy="${f1(y - s * 0.15)}" r="${f1(s * 0.18)}" fill="#C2362B"/>`;
    }
    case 'controls': {
      const [x, y] = m.P(...d.at);
      return `<rect x="${f1(x - 11)}" y="${f1(y - 7)}" width="22" height="14" rx="2.5" fill="#5B6B8C" stroke="${INK}" stroke-width="2"/><circle cx="${f1(x - 5.5)}" cy="${f1(y - 2.5)}" r="2" fill="#F15B5B"/><circle cx="${f1(x)}" cy="${f1(y - 2.5)}" r="2" fill="#FFD23F"/><circle cx="${f1(x + 5.5)}" cy="${f1(y - 2.5)}" r="2" fill="#3DDC97"/><path d="M${f1(x - 6)} ${f1(y + 3)} h12" stroke="#5BC8F5" stroke-width="2" stroke-linecap="round"/>`;
    }
    case 'flower': {
      const [x, y] = m.P(...d.at);
      return `<g stroke="${INK}" stroke-width="1.4">${[0, 1, 2, 3, 4].map((k) => `<circle cx="${f1(x + Math.cos(k * 1.257) * d.size * 0.6)}" cy="${f1(y + Math.sin(k * 1.257) * d.size * 0.6)}" r="${f1(d.size * 0.5)}" fill="${d.color}"/>`).join('')}<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(d.size * 0.38)}" fill="#FFD23F"/></g>`;
    }
    case 'buckle': {
      const [x, y] = m.P(...d.at);
      return `<rect x="${f1(x - d.size / 2)}" y="${f1(y - d.size / 2)}" width="${d.size}" height="${d.size}" rx="1.5" fill="${d.color}" stroke="${INK}" stroke-width="1.8"/>`;
    }
    case 'zip': {
      const a = m.P(0, d.v0);
      return `${detailSvg({ kind: 'line', from: [0, d.v0], to: [0, d.v1], color: d.color, width: 2.4 }, m)}<rect x="${f1(a[0] - 2.5)}" y="${f1(a[1] + 1)}" width="5" height="7" rx="1.5" fill="#E9ECF5" stroke="${INK}" stroke-width="1.4"/>`;
    }
  }
}

/** One sleeve: the arm's own shape, cut across the arm at the cuff. */
function sleeveSvg(id: string, arm: ArmFit, top: TopDef, side: 'l' | 'r') {
  const kind = top.sleeves ?? 'short';
  if (kind === 'none') return '';
  const reach = kind === 'long' ? 0.84 : kind === 'cap' ? 0.32 : 0.55;
  const [sx, sy] = arm.shoulder;
  const ax = arm.hand[0] - sx;
  const ay = arm.hand[1] - sy;
  const len = Math.hypot(ax, ay) || 1;
  const n: [number, number] = [ax / len, ay / len];
  const p: [number, number] = [-n[1], n[0]];
  const at = (t: number, s: number): [number, number] => [sx + n[0] * len * t + p[0] * s, sy + n[1] * len * t + p[1] * s];
  const W = 60;
  // Everything on the shoulder side of the cuff line.
  const region = (t: number) => polyPath([at(t, W), at(t, -W), at(-1.5, -W), at(-1.5, W)]);
  const color = top.sleeveColor ?? top.color;
  const trim = top.trim ?? darker(top.color);
  const cuffW = 5;
  const stripes: string[] = [];
  const bands = top.pattern?.find((q) => q.kind === 'bands' && q.sleeves) as Extract<TopPattern, { kind: 'bands' }> | undefined;
  if (bands) {
    // Stripes run around the sleeve, in the same colors as the body's.
    const colors = bands.bands.map((b) => b[2]);
    const step = 0.16;
    for (let t = 0.2, k = 0; t < reach - 0.08; t += step * 1.6, k++) {
      stripes.push(`<path d="${polyPath([at(t, W), at(t, -W), at(t + step * 0.8, -W), at(t + step * 0.8, W)])}" fill="${colors[k % colors.length]}"/>`);
    }
  }
  const vs = top.pattern?.find((q) => q.kind === 'vstripes' && q.sleeves) as Extract<TopPattern, { kind: 'vstripes' }> | undefined;
  if (vs) for (const s of [-4, 4]) stripes.push(`<path d="${polyPath([at(-0.5, s - 1.6), at(1, s - 1.6), at(1, s + 1.6), at(-0.5, s + 1.6)])}" fill="${vs.color}"/>`);
  if (top.sleeveStripe) stripes.push(`<path d="${polyPath([at(reach * 0.5, W), at(reach * 0.5, -W), at(reach * 0.5 + 0.12, -W), at(reach * 0.5 + 0.12, W)])}" fill="${top.sleeveStripe}"/>`);
  const cuff = polyPath([at(reach, W), at(reach, -W), at(reach - cuffW / len, -W), at(reach - cuffW / len, W)]);
  const edge = `M${pt(at(reach, W))} L${pt(at(reach, -W))}`;
  return [
    `<g class="kk-sleeve kk-sleeve-${side}" stroke="none">`,
    `<defs><clipPath id="${id}-cut"><path d="${region(reach)}"/></clipPath><clipPath id="${id}-arm"><path d="${arm.d}"/></clipPath><clipPath id="${id}-cut2"><path d="${region(reach + 1.5 / len)}"/></clipPath></defs>`,
    `<g clip-path="url(#${id}-cut)"><path d="${arm.d}" fill="${color}"/><g clip-path="url(#${id}-arm)">${stripes.join('')}</g><path d="${arm.d}" fill="url(#kkg-shade)"/></g>`,
    `<g clip-path="url(#${id}-arm)"><path d="${cuff}" fill="${trim}"/><path d="${edge}" stroke="${INK}" stroke-width="2.8"/></g>`,
    `<g clip-path="url(#${id}-cut2)"><path d="${arm.d}" fill="none" stroke="${INK}" stroke-width="${arm.stroke + 0.5}" stroke-linejoin="round"/></g>`,
    `</g>`,
  ].join('');
}

/** The collar: a rib just under the chin (the head covers the rest), or along a visible neckline. */
function collarSvg(fit: PetFit, m: ReturnType<typeof torsoMap>, top: TopDef, outline: string) {
  const kind = top.collar ?? 'crew';
  if (kind === 'none') return '';
  const trim = top.trim ?? darker(top.color);
  let line: [number, number][];
  if (fit.neckline) {
    const [l, r] = m.edgeAt(m.top);
    line = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const x = (1 - t) * (1 - t) * l + 2 * t * (1 - t) * 100 + t * t * r;
      const y = (1 - t) * (1 - t) * m.top + 2 * t * (1 - t) * (m.top + fit.neckline.dip * 2) + t * t * m.top;
      line.push([x, y + 2]);
    }
  } else {
    line = (fit.chin ?? []).map(([x, y]) => [x, y + 2.5] as [number, number]);
  }
  if (line.length < 2) return '';
  const d = polyPath(line, false);
  if (kind === 'puff') {
    const puffs = line.filter((_, i) => i % 3 === 0).map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y + 1)}" r="4.6" fill="#fff" stroke="${INK}" stroke-width="2"/>`);
    return `<g clip-path="url(#kkg-shirt)">${puffs.join('')}</g>`;
  }
  return `<g clip-path="url(#kkg-shirt)"><path d="${d}" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${trim}" stroke-width="4.6" stroke-linecap="round"/></g>${outline ? '' : ''}`;
}

function skirtSvg(fit: PetFit, m: ReturnType<typeof torsoMap>, top: TopDef, hemPath: ReturnType<typeof shirtOutline>) {
  const s = top.skirt!;
  const [ly, ry] = [m.P(-1, s.from), m.P(1, s.from)];
  const bottom = m.hemY + s.drop;
  const bl: [number, number] = [hemPath.xL - s.flare, bottom];
  const br: [number, number] = [hemPath.xR + s.flare, bottom];
  let d = `M${pt([ly[0] - OUTSET, ly[1]])} Q${pt([ly[0] - s.flare * 0.4, (ly[1] + bottom) / 2])} ${pt(bl)}`;
  if (s.frill) {
    const n = 7;
    for (let k = 1; k <= n; k++) {
      const x0 = bl[0] + ((br[0] - bl[0]) * (k - 1)) / n;
      const x1 = bl[0] + ((br[0] - bl[0]) * k) / n;
      d += ` Q${pt([(x0 + x1) / 2, bottom + 6])} ${pt([x1, bottom])}`;
    }
  } else d += ` Q${pt([100, bottom + 5])} ${pt(br)}`;
  d += ` Q${pt([ry[0] + s.flare * 0.4, (ry[1] + bottom) / 2])} ${pt([ry[0] + OUTSET, ry[1]])} Z`;
  let dots = '';
  if (s.dots) {
    for (const [fx, fy, r] of [[0.22, 0.45, 3.2], [0.5, 0.7, 3.6], [0.78, 0.45, 3.2], [0.36, 0.85, 2.6], [0.64, 0.85, 2.6]] as const) {
      dots += `<circle cx="${f1(bl[0] + (br[0] - bl[0]) * fx)}" cy="${f1(ly[1] + (bottom - ly[1]) * fy)}" r="${r}" fill="${s.dots}"/>`;
    }
  }
  return `<defs><clipPath id="kkg-skirt"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${s.color}"/><g clip-path="url(#kkg-skirt)">${dots}</g><path d="${d}" fill="url(#kkg-shade)"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="${fit.stroke}" stroke-linejoin="round"/>`;
}

function backSvg(fit: PetFit, top: TopDef) {
  const b = top.back;
  if (!b) return '';
  const [sl, sr] = fit.points.shoulders as [[number, number], [number, number]];
  if (b.kind === 'cape') {
    const bottom = fit.hem.y + 4;
    const d = `M${pt([sl[0] + 4, sl[1] - 6])} L${pt([sr[0] - 4, sr[1] - 6])} C ${pt([sr[0] + 18, sr[1] + 20])}, ${pt([sr[0] + 30, bottom - 20])}, ${pt([sr[0] + 26, bottom])} Q 100 ${f1(bottom + 6)} ${pt([sl[0] - 26, bottom])} C ${pt([sl[0] - 30, bottom - 20])}, ${pt([sl[0] - 18, sl[1] + 20])}, ${pt([sl[0] + 4, sl[1] - 6])} Z`;
    return `<path d="${d}" fill="${b.color}" stroke="${INK}" stroke-width="${fit.stroke}" stroke-linejoin="round"/><path d="${d}" fill="url(#kkg-shade)"/>`;
  }
  const wing = (x: number, y: number, dir: number) =>
    `<ellipse cx="${f1(x + dir * 14)}" cy="${f1(y - 12)}" rx="15" ry="9" fill="${b.color}" fill-opacity=".9" stroke="${INK}" stroke-width="2.6" transform="rotate(${dir * -28} ${f1(x + dir * 14)} ${f1(y - 12)})"/>`;
  return wing(sl[0], sl[1], -1) + wing(sr[0], sr[1], 1);
}

/**
 * The pet's picture with this top on. `svg` is the species file (tagged), `fit` its measurements.
 * Returns the picture unchanged if either is missing.
 */
export function dressPetSvg(svg: string, fit: PetFit | undefined, top: TopDef | undefined) {
  if (!fit || !top || !svg.includes('class="kk-top"')) return svg;
  const m = torsoMap(fit);
  const outline = shirtOutline(fit, m);
  const shading = `<radialGradient id="kkg-shade" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="${INK}" stop-opacity=".2"/></radialGradient>`;
  const defs = `<defs>${shading}<clipPath id="kkg-shirt"><path d="${outline.d}"/></clipPath></defs>`;
  // Feet go back in front of the hem, from just above it down.
  const lift = 3;
  const below: [number, number][] = [[0, 200], [0, m.hemY - lift]];
  for (let k = 0; k <= 12; k++) {
    const [x, y] = outline.hem(1 - k / 12);
    below.push([x, y - lift]);
  }
  below.push([200, m.hemY - lift], [200, 200]);
  const feet = copyTagged(svg, 'kk-feet');
  const torso = [
    `<g class="kk-shirt" stroke="none">`,
    defs,
    `<path d="${outline.d}" fill="${top.color}"/>`,
    `<g clip-path="url(#kkg-shirt)">${(top.pattern ?? []).map((p) => patternSvg(p, m)).join('')}${(top.details ?? []).map((d) => detailSvg(d, m)).join('')}</g>`,
    `<path d="${outline.d}" fill="url(#kkg-shade)"/>`,
    collarSvg(fit, m, top, outline.d),
    `<path d="${outline.d}" fill="none" stroke="${INK}" stroke-width="${fit.stroke}" stroke-linejoin="round" stroke-linecap="round"/>`,
    top.skirt ? skirtSvg(fit, m, top, outline) : '',
    feet ? `<defs><clipPath id="kkg-feet"><path d="${polyPath(below)}"/></clipPath></defs><g clip-path="url(#kkg-feet)">${feet}</g>` : '',
    `</g>`,
  ].join('');
  // Spots and marks on the body that are drawn later in the picture (on top) are covered by the top.
  let out = svg.replace(/<\w+ class="kk-body-mark"[^>]*\/>/g, '').replace('<g class="kk-top"/>', torso);
  out = out.replace('<g class="kk-back"/>', `<g class="kk-back" stroke="none">${backSvg(fit, top)}</g>`);
  for (const side of ['l', 'r'] as const) {
    const arm = fit.arms[side];
    if (!arm) continue;
    out = out.replace(new RegExp(`<path class="kk-arm-${side}"[^>]*/>`), (el) => `<g class="kk-arm kk-arm-${side}-part">${el}${sleeveSvg(`kkg-sl-${side}`, arm, top, side)}</g>`);
  }
  return out;
}
