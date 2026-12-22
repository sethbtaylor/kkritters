// Measures each pet's body so clothes can be built to fit it. Reads the tagged parts in
// public/assets/species/*.svg (class kk-torso, kk-arm-l / kk-arm-r, kk-head, kk-feet) and writes
// public/assets/sprites/fit.json: the torso outline and its left/right edge at every height, the
// chin line, each arm's shape with its shoulder and hand, and the fit points (neck, shoulders,
// wrists, waist, hips, hem). Run it again after changing a pet's body:
//   node client/scripts/build-fit.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const speciesDir = join(root, 'species');

/**
 * Per-species choices the shapes can't tell us:
 * - neckline: pets whose head and body are one shape (penguin, shark...) get a visible neckline
 *   at this height, dipping this much in the middle. Everyone else's collar tucks under the chin.
 * - hem: where the bottom of a top sits at the sides, and how far it curves down in the middle.
 */
const CHOICES = {
  cat: { hem: [186, 3] },
  dog_beagle: { hem: [186, 3] },
  dog_husky: { hem: [186, 3] },
  dog_dalmatian: { hem: [186, 3] },
  dog_corgi: { hem: [186, 3] },
  dog_poodle: { hem: [186, 3] },
  dog_pug: { hem: [186, 3] },
  bunny: { hem: [186, 3] },
  fox: { hem: [186, 3] },
  panda: { hem: [186, 3] },
  frog: { hem: [186, 3] },
  highland_cow: { hem: [181, 3] },
  penguin: { neckline: [112, 7], hem: [183, 4] },
  shark: { neckline: [121, 6], hem: [182, 4] },
  dolphin: { neckline: [121, 6], hem: [176, 4] },
  sea_turtle: { hem: [184, 3] },
  octopus: { neckline: [129, 3], hem: [147, 3] },
};

// ---- a small SVG path reader: turns a path into points along its outline ----
function samplePath(d, step = 0.5) {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g);
  const pts = [];
  let i = 0;
  let cmd = '';
  let x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0;
  let first = null;
  let lastVertex = null;
  const num = () => parseFloat(toks[i++]);
  const line = (x2, y2) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x, y2 - y) / step));
    for (let k = 1; k <= n; k++) pts.push([x + ((x2 - x) * k) / n, y + ((y2 - y) * k) / n]);
    x = x2; y = y2;
  };
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
    const n = Math.max(2, Math.ceil(len / step));
    const [x0, y0] = [x, y];
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      pts.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
    }
    lcx = x2; lcy = y2; x = x3; y = y3;
  };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = num() + ox; y = num() + oy; sx = x; sy = y;
        pts.push([x, y]);
        if (!first) first = [x, y];
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': line(num() + ox, num() + oy); break;
      case 'H': line(num() + ox, y); break;
      case 'V': line(x, num() + oy); break;
      case 'C': { const a = [num() + ox, num() + oy, num() + ox, num() + oy, num() + ox, num() + oy]; cubic(...a); break; }
      case 'S': { const x1 = 2 * x - lcx, y1 = 2 * y - lcy; const a = [num() + ox, num() + oy, num() + ox, num() + oy]; cubic(x1, y1, ...a); break; }
      case 'Q': {
        const qx = num() + ox, qy = num() + oy, ex = num() + ox, ey = num() + oy;
        cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
        break;
      }
      case 'Z': lastVertex = [x, y]; line(sx, sy); break;
      default: throw new Error(`path command ${cmd} not supported: ${d}`);
    }
    if (cmd.toUpperCase() !== 'Z') lastVertex = [x, y];
  }
  return { pts, first, lastVertex };
}

/** Where a horizontal (or vertical) line crosses a closed outline. */
function crossings(pts, at, vertical = false) {
  const out = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    const [a0, a1, b0, b1] = vertical ? [a[1], a[0], b[1], b[0]] : [a[0], a[1], b[0], b[1]];
    if ((a1 <= at && b1 > at) || (b1 <= at && a1 > at)) out.push(a0 + ((at - a1) / (b1 - a1)) * (b0 - a0));
  }
  return out;
}

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const r1 = (n) => Math.round(n * 10) / 10;
const elementsWith = (svg, cls) => [...svg.matchAll(new RegExp(`<(\\w+)[^>]*class="${cls}"[^>]*>`, 'g'))];

/** The stroke width an element is drawn with (its own, or its group's). */
function strokeWidthOf(svg, index, tag) {
  const own = attr(tag, 'stroke-width');
  if (own) return parseFloat(own);
  const before = svg.slice(0, index);
  const open = before.lastIndexOf('<g ');
  return parseFloat(attr(before.slice(open, before.indexOf('>', open) + 1), 'stroke-width') ?? '4');
}

/** Lowest-top of the feet: ellipses, rects, circles in groups, and paths. */
function feetTop(svg) {
  let top = Infinity;
  for (const m of elementsWith(svg, 'kk-feet')) {
    const tag = m[0];
    if (m[1] === 'ellipse') top = Math.min(top, parseFloat(attr(tag, 'cy')) - parseFloat(attr(tag, 'ry')));
    else if (m[1] === 'rect') top = Math.min(top, parseFloat(attr(tag, 'y')));
    else if (m[1] === 'path' && !/ v\d/.test(attr(tag, 'd'))) top = Math.min(top, ...samplePath(attr(tag, 'd')).pts.map((p) => p[1]));
    else if (m[1] === 'g') {
      const body = svg.slice(m.index, svg.indexOf('</g>', m.index));
      for (const c of body.matchAll(/<circle[^>]*>/g)) top = Math.min(top, parseFloat(attr(c[0], 'cy')) - parseFloat(attr(c[0], 'r')));
    }
  }
  return Number.isFinite(top) ? r1(top) : null;
}

const fit = {};
for (const file of readdirSync(speciesDir).filter((f) => f.endsWith('.svg')).sort()) {
  const id = file.replace(/\.svg$/, '');
  const svg = readFileSync(join(speciesDir, file), 'utf8');
  const torsoEl = elementsWith(svg, 'kk-torso')[0];
  if (!torsoEl) continue; // not dressable (e.g. the Puffhen)
  const choice = CHOICES[id];
  if (!choice) throw new Error(`${id}: add it to CHOICES in build-fit.mjs`);

  const torsoD = attr(torsoEl[0], 'd');
  const torso = samplePath(torsoD).pts;
  const ys = torso.map((p) => p[1]);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const edges = [];
  for (let y = Math.ceil(top) + 0.5; y < bottom; y += 1) {
    const xs = crossings(torso, y);
    if (xs.length >= 2) edges.push([y, r1(Math.min(...xs)), r1(Math.max(...xs))]);
  }

  // The chin: the bottom of the head (and muzzle) at each x.
  const heads = elementsWith(svg, 'kk-head').map((m) => samplePath(attr(m[0], 'd')).pts);
  let chin = null;
  if (heads.length) {
    chin = [];
    for (let x = 20; x <= 180; x += 2) {
      const ys2 = heads.flatMap((h) => crossings(h, x, true));
      if (ys2.length) chin.push([x, r1(Math.max(...ys2))]);
    }
  }

  const arms = {};
  for (const side of ['l', 'r']) {
    const m = elementsWith(svg, `kk-arm-${side}`)[0];
    if (!m) continue;
    const d = attr(m[0], 'd');
    const { pts, first, lastVertex } = samplePath(d);
    const shoulder = [(first[0] + lastVertex[0]) / 2, (first[1] + lastVertex[1]) / 2];
    let hand = pts[0];
    for (const p of pts) if (Math.hypot(p[0] - shoulder[0], p[1] - shoulder[1]) > Math.hypot(hand[0] - shoulder[0], hand[1] - shoulder[1])) hand = p;
    // Arms drawn before the body hang behind it (penguin flippers, shark fins).
    const behind = m.index < torsoEl.index;
    arms[side] = { d, stroke: strokeWidthOf(svg, m.index, m[0]), shoulder: shoulder.map(r1), hand: hand.map(r1), behind };
  }

  const edgeAt = (y) => edges.reduce((best, e) => (Math.abs(e[0] - y) < Math.abs(best[0] - y) ? e : best), edges[0]);
  const neckline = choice.neckline ? { y: choice.neckline[0], dip: choice.neckline[1] } : null;
  const chinMid = chin?.find((c) => c[0] === 100)?.[1];
  const neckY = neckline ? neckline.y : Math.max(top, chinMid ?? top);
  const hem = { y: choice.hem[0], sag: choice.hem[1] };
  const waist = edgeAt(neckY + (hem.y - neckY) * 0.45);
  const hips = edgeAt(hem.y - 6);

  fit[id] = {
    stroke: strokeWidthOf(svg, torsoEl.index, torsoEl[0]),
    torso: { d: torsoD, top: r1(top), bottom: r1(bottom), edges },
    chin,
    neckline,
    hem,
    feetTop: feetTop(svg),
    arms,
    points: {
      neck: [100, r1(neckY)],
      shoulders: [arms.l?.shoulder ?? [edgeAt(neckY + 4)[1], neckY + 4], arms.r?.shoulder ?? [edgeAt(neckY + 4)[2], neckY + 4]],
      wrists: [arms.l?.hand ?? null, arms.r?.hand ?? null],
      waist: { y: waist[0], left: waist[1], right: waist[2] },
      hips: { y: hips[0], left: hips[1], right: hips[2] },
    },
  };
}

const out = join(root, 'sprites', 'fit.json');
writeFileSync(out, JSON.stringify(fit) + '\n');
console.log(`wrote ${Object.keys(fit).length} pets to ${out}`);
