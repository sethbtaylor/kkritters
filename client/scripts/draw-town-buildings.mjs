// Draws the town-map buildings (client/public/assets/ui/town-*.svg and store-*.svg) in one shared
// style: front walls with real materials (brick, siding, stone), roofs seen from a little above,
// framed windows, awnings and cornices. Every enterable building has its door in the middle,
// where the map puts the door cells.
// Run from the repo root: node client/scripts/draw-town-buildings.mjs
import { writeFileSync } from 'node:fs';

const OUT = new URL('../public/assets/ui/', import.meta.url);
const INK = '#3b3450';
const DARK = '#1e1a2e';
const FONT = "Fredoka, 'Arial Rounded MT Bold', Arial, sans-serif";

// ---------- tiny SVG helpers ----------
const n = (v) => Math.round(v * 10) / 10;
const rgb = (c) => c.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
const mix = (a, b, t) =>
  '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const dk = (c, t = 0.2) => mix(c, DARK, t);
const lt = (c, t = 0.3) => mix(c, '#ffffff', t);
const ol = (w = 1.4) => ` stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`;
const rect = (x, y, w, h, fill, extra = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${extra}/>`;
const poly = (pts, fill, extra = '') =>
  `<polygon points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" fill="${fill}"${extra}/>`;
const circle = (cx, cy, r, fill, extra = '') => `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
const text = (x, y, s, size, fill, extra = '') =>
  `<text x="${n(x)}" y="${n(y)}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="${size}" fill="${fill}"${extra}>${s.replace(/&/g, '&amp;')}</text>`;
const shadowRect = (x, y, w, h, o = 0.18) => rect(x, y, w, h, DARK, ` opacity="${o}"`);

class Art {
  constructor(file, W, H, note) {
    Object.assign(this, { file, W, H, note });
    this.defs = new Map();
    this.parts = [];
  }
  add(...s) {
    this.parts.push(...s);
    return this;
  }
  def(id, body) {
    if (!this.defs.has(id)) this.defs.set(id, body);
    return `url(#${id})`;
  }
  save() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.W} ${this.H}">
  <!-- ${this.note} Drawn by client/scripts/draw-town-buildings.mjs. -->
  <defs>
    ${[...this.defs.values()].join('\n    ')}
  </defs>
  ${this.parts.join('\n  ')}
</svg>
`;
    writeFileSync(new URL(`${this.file}.svg`, OUT), svg);
  }
}

// ---------- materials ----------
const brick = (a, c, id = 'brick') => {
  const m = mix(c, '#efe6da', 0.6);
  return a.def(
    id,
    `<pattern id="${id}" width="30" height="14" patternUnits="userSpaceOnUse">${rect(0, 0, 30, 14, m)}${rect(0.7, 0.7, 13.6, 5.6, c)}${rect(15.7, 0.7, 13.6, 5.6, dk(c, 0.1))}${rect(-7.3, 7.7, 13.6, 5.6, lt(c, 0.07))}${rect(7.7, 7.7, 13.6, 5.6, c)}${rect(22.7, 7.7, 13.6, 5.6, dk(c, 0.06))}</pattern>`,
  );
};
const siding = (a, c, id = 'siding') =>
  a.def(id, `<pattern id="${id}" width="10" height="9" patternUnits="userSpaceOnUse">${rect(0, 0, 10, 9, c)}${rect(0, 0, 10, 1, lt(c, 0.35))}${rect(0, 7.4, 10, 1.6, dk(c, 0.16))}</pattern>`);
const stone = (a, c, id = 'stone') =>
  a.def(
    id,
    `<pattern id="${id}" width="40" height="20" patternUnits="userSpaceOnUse">${rect(0, 0, 40, 20, lt(c, 0.35))}${rect(1, 1, 18, 8, c)}${rect(21, 1, 18, 8, dk(c, 0.06))}${rect(-9, 11, 18, 8, lt(c, 0.06))}${rect(11, 11, 18, 8, c)}${rect(31, 11, 18, 8, dk(c, 0.04))}</pattern>`,
  );
const shingles = (a, c, id = 'shingle') =>
  a.def(
    id,
    `<pattern id="${id}" width="18" height="12" patternUnits="userSpaceOnUse">${rect(0, 0, 18, 12, c)}${rect(0, 6, 18, 6, lt(c, 0.07))}${rect(0, 5.2, 18, 0.9, dk(c, 0.3))}${rect(0, 11.2, 18, 0.9, dk(c, 0.3))}${rect(0, 0, 0.9, 6, dk(c, 0.25))}${rect(9, 6, 0.9, 6, dk(c, 0.25))}</pattern>`,
  );
const seams = (a, c, id = 'seam') =>
  a.def(id, `<pattern id="${id}" width="12" height="10" patternUnits="userSpaceOnUse">${rect(0, 0, 12, 10, c)}${rect(0, 0, 1.6, 10, lt(c, 0.4))}${rect(1.6, 0, 1, 10, dk(c, 0.2))}</pattern>`);
const vgrad = (a, id, stops) =>
  a.def(
    id,
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join('')}</linearGradient>`,
  );
const glass = (a) =>
  a.def('glass', `<linearGradient id="glass" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#E6F5FF"/><stop offset=".55" stop-color="#9CCBEA"/><stop offset="1" stop-color="#6A9CC8"/></linearGradient>`);
const shopGlass = (a) => vgrad(a, 'shopglass', [[0, '#BFE0F4'], [0.45, '#EAF2EE'], [1, '#FFE6B5']]);
const wallShade = (a) => vgrad(a, 'shade', [[0, DARK, 0.2], [0.12, DARK, 0], [0.85, DARK, 0], [1, DARK, 0.16]]);
const sideShade = (a) =>
  a.def('side', `<linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="${DARK}" stop-opacity="0"/><stop offset="1" stop-color="${DARK}" stop-opacity=".18"/></linearGradient>`);
const roofLight = (a) => vgrad(a, 'rooflight', [[0, '#fff', 0.22], [1, DARK, 0.1]]);

// ---------- building parts ----------
function ground(a, L, R) {
  a.add(`<ellipse cx="${n((L + R) / 2)}" cy="${a.H - 3}" rx="${n((R - L) / 2 + 4)}" ry="4" fill="${DARK}" opacity=".18"/>`);
}

function wall(a, L, T, R, B, fill) {
  a.add(rect(L, T, R - L, B - T, fill, ol(1.6)), rect(L, T, R - L, B - T, wallShade(a)), rect(L, T, R - L, B - T, sideShade(a)));
}

function foundation(a, L, R, B, h = 6, c = '#BDB5AA') {
  a.add(rect(L - 1, B - h, R - L + 2, h, c, ol(1.2)));
}

function band(a, L, R, y, h, c) {
  a.add(rect(L, y, R - L, h, c, ol(1.1)), shadowRect(L, y + h, R - L, 2, 0.14));
}

function cornice(a, L, R, y, h, c) {
  let dentils = '';
  for (let x = L + 1; x < R - 4; x += 8) dentils += rect(x, y + h - 4, 4, 3, dk(c, 0.25));
  a.add(rect(L - 4, y, R - L + 8, h, c, ol(1.4)), rect(L - 3, y + 1, R - L + 6, 2, lt(c, 0.5)), dentils, shadowRect(L, y + h, R - L, 2.5));
}

/** Flat roof seen from a little above: the front parapet's coping, the roof behind, the far parapet. */
function flatRoof(a, L, R, T, depth, coping, roof) {
  const top = T - 4 - depth;
  a.add(
    poly([[L + 1, T - 4], [R - 1, T - 4], [R - 7, top], [L + 7, top]], roof, ol(1.4)),
    poly([[L + 1, T - 4], [R - 1, T - 4], [R - 7, top], [L + 7, top]], roofLight(a)),
    rect(L + 7, top - 3, R - L - 14, 3.5, dk(coping, 0.12), ol(1)),
    rect(L - 3, T - 5, R - L + 6, 5, coping, ol(1.3)),
  );
}

function acUnit(a, x, y) {
  a.add(
    poly([[x, y - 10], [x + 22, y - 10], [x + 26, y - 14], [x + 4, y - 14]], '#E3E6EA', ol(1)),
    rect(x, y - 10, 22, 10, '#C3C8CF', ol(1)),
    circle(x + 15, y - 12, 2.2, '#9aa1ab'),
    [3, 5.5, 8].map((d) => rect(x + 3, y - 10 + d, 9, 1, '#9aa1ab')).join(''),
  );
}

function vent(a, x, y) {
  a.add(rect(x, y - 9, 4, 9, '#B0B6BE', ol(1)), rect(x - 1.5, y - 11, 7, 2.5, '#9aa1ab', ol(1)));
}

/** Pitched roof seen from the front and a little above. `hip` slopes the ends in too. */
function pitchedRoof(a, L, R, T, depth, color, { ov = 8, inset = 10, fascia = '#FFFFFF', hip = false, id = 'shingle', metal = false } = {}) {
  const x1 = L - ov;
  const x2 = R + ov;
  const top = T - depth;
  const i = hip ? depth * 0.9 : inset;
  const pts = [[x1, T], [x2, T], [x2 - i, top], [x1 + i, top]];
  a.add(
    poly(pts, metal ? seams(a, color, id) : shingles(a, color, id), ol(1.6)),
    poly(pts, roofLight(a)),
    path(`M${n(x1 + i)} ${n(top)} H ${n(x2 - i)}`, 'none', ` stroke="${dk(color, 0.35)}" stroke-width="3" stroke-linecap="round"`),
    rect(x1, T - 2, x2 - x1, 5, fascia, ol(1.2)),
    shadowRect(x1 + 3, T + 3, x2 - x1 - 6, 3, 0.2),
  );
}

function chimney(a, x, base, w, h, c) {
  a.add(rect(x, base - h, w, h, brick(a, c, 'chimney'), ol(1.3)), rect(x - 2, base - h - 4, w + 4, 4, '#8A8A92', ol(1.2)));
}

/** A small gabled window poking out of a pitched roof. */
function dormer(a, cx, base, w, h, wallFill, roofColor, trim = '#FFFFFF') {
  a.add(rect(cx - w / 2, base - h, w, h, wallFill, ol(1.3)));
  win(a, cx - w / 2 + 8, base - h + 7, w - 16, h - 14, { trim, sillShadow: false });
  a.add(
    poly([[cx - w / 2 - 6, base - h + 2], [cx + w / 2 + 6, base - h + 2], [cx, base - h - 15]], shingles(a, roofColor, 'dormer'), ol(1.4)),
    path(`M${n(cx - w / 2 - 6)} ${n(base - h + 2)} L ${n(cx)} ${n(base - h - 15)} L ${n(cx + w / 2 + 6)} ${n(base - h + 2)}`, 'none', ` stroke="${trim}" stroke-width="3" stroke-linejoin="round"`),
  );
}

const FLOWERS = ['#FF6F91', '#FFD23F', '#FFFFFF'];

/** A framed window with a sill. Options: trim, mullions (cross|v|h|grid|none), shutter, lintel, box, curtain. */
function win(a, x, y, w, h, o = {}) {
  const t = o.trim ?? '#FFFFFF';
  let s = '';
  if (o.shutter) {
    for (const sx of [x - 13, x + w + 4]) {
      s += rect(sx, y - 2, 9, h + 4, o.shutter, ol(1.1));
      for (let yy = y + 3; yy < y + h; yy += 4) s += rect(sx + 1.5, yy, 6, 1, dk(o.shutter, 0.25));
    }
  }
  if (o.lintel) s += rect(x - 4, y - 8, w + 8, 5, o.lintel, ol(1.1));
  s += rect(x - 2.5, y - 2.5, w + 5, h + 5, t, ol(1.3));
  s += rect(x, y, w, h, glass(a));
  if (o.curtain) s += poly([[x, y], [x + w * 0.32, y], [x, y + h * 0.75]], o.curtain) + poly([[x + w, y], [x + w * 0.68, y], [x + w, y + h * 0.75]], o.curtain);
  s += shadowRect(x, y, w, 3);
  s += poly([[x + w * 0.12, y + h], [x + w * 0.5, y], [x + w * 0.66, y], [x + w * 0.28, y + h]], '#fff', ' opacity=".22"');
  const m = o.mullions ?? 'cross';
  if (m === 'cross' || m === 'v') s += rect(x + w / 2 - 1.2, y, 2.4, h, t);
  if (m === 'cross' || m === 'h') s += rect(x, y + h * 0.46 - 1.2, w, 2.4, t);
  if (m === 'grid') s += [1, 2].map((k) => rect(x + (w * k) / 3 - 1, y, 2, h, t)).join('') + rect(x, y + h / 2 - 1, w, 2, t);
  s += rect(x - 5, y + h + 2.5, w + 10, 4, o.sill ?? t, ol(1.1));
  if (o.sillShadow !== false) s += shadowRect(x - 4, y + h + 6.5, w + 8, 2, 0.15);
  if (o.box) {
    for (let i = 0; i < 4; i++) s += circle(x + 3 + (i * (w - 6)) / 3, y + h + 6, 3.2, FLOWERS[i % 3], ol(0.8));
    s += rect(x - 3, y + h + 7, w + 6, 6, o.box, ol(1.1));
  }
  a.add(s);
}

/** A door standing on the foot line B (on a step unless step: false). */
function door(a, cx, B, w, h, color, o = {}) {
  const foot = o.step === false ? B : B - 4;
  const x = cx - w / 2;
  const y = foot - h;
  let s = '';
  if (o.step !== false) s += rect(x - 9, B - 4, w + 18, 4, o.stepColor ?? '#CFC8BE', ol(1.1));
  s += rect(x - 3.5, y - 3.5, w + 7, h + 3.5, o.trim ?? '#FFFFFF', ol(1.3));
  if (o.glassDoor) {
    const f = o.frame ?? '#8E96A3';
    s += rect(x, y, w, h, f, ol(1.2));
    const panes = o.single ? [[x + 4, w - 8]] : [[x + 3, w / 2 - 5], [x + w / 2 + 2, w / 2 - 5]];
    for (const [px, pw] of panes) {
      s += rect(px, y + 4, pw, h - 12, shopGlass(a));
      s += poly([[px + pw * 0.15, y + h - 8], [px + pw * 0.6, y + 4], [px + pw * 0.8, y + 4], [px + pw * 0.35, y + h - 8]], '#fff', ' opacity=".3"');
      s += rect(px + (o.single ? pw - 4 : px < cx ? pw - 3 : 1), y + h * 0.45, 2, 10, '#E8E8EE', ol(0.6));
    }
  } else {
    s += rect(x, y, w, h, color, ol(1.2));
    if (o.double) s += rect(cx - 0.8, y, 1.6, h, dk(color, 0.35));
    s += rect(x + 5, y + 5, w - 10, h * 0.32, glass(a), ol(1));
    s += rect(x + 5, y + h * 0.48, w - 10, h * 0.42, 'none', ` stroke="${dk(color, 0.3)}" stroke-width="1.2"`);
    s += circle(o.double ? cx + 4 : x + w - 6, y + h * 0.55, 2.2, '#F2C14E', ol(0.8));
  }
  a.add(s);
}

function lamp(a, x, y) {
  a.add(
    circle(x, y + 5, 9, '#FFE38A', ' opacity=".35"'),
    rect(x - 5, y - 1, 10, 2.5, INK),
    poly([[x - 4, y + 1.5], [x + 4, y + 1.5], [x + 3, y + 9], [x - 3, y + 9]], '#FFF2B3', ol(1)),
    rect(x - 3.5, y + 9, 7, 2, INK),
  );
}

function awning(a, x1, x2, y, drop, c1, c2 = '#FFFFFF', id = 'awn') {
  const pat = a.def(id, `<pattern id="${id}" width="16" height="40" patternUnits="userSpaceOnUse">${rect(0, 0, 8, 40, c1)}${rect(8, 0, 8, 40, c2)}</pattern>`);
  const fold = vgrad(a, 'awnshade', [[0, '#fff', 0.25], [1, DARK, 0.18]]);
  const pts = [[x1 + 2, y], [x2 - 2, y], [x2 + 3, y + drop], [x1 - 3, y + drop]];
  const k = Math.max(1, Math.round((x2 - x1 + 6) / 16));
  const sw = (x2 - x1 + 6) / k;
  let d = `M${n(x1 - 3)} ${n(y + drop)}`;
  for (let i = 0; i < k; i++) d += ` q ${n(sw / 2)} 9 ${n(sw)} 0`;
  a.add(shadowRect(x1, y + drop + 4, x2 - x1, 7, 0.16), poly(pts, pat, ol(1.4)), poly(pts, fold), path(`${d} Z`, pat, ol(1.3)));
}

function sign(a, cx, y, w, h, label, bg, fg, size, iconShift = 0) {
  a.add(
    rect(cx - w / 2 + 2, y + 3, w, h, DARK, ' opacity=".2" rx="3"'),
    rect(cx - w / 2, y, w, h, bg, `${ol(1.5)} rx="3"`),
    rect(cx - w / 2 + 3, y + 3, w - 6, h - 6, 'none', ` stroke="${fg}" stroke-opacity=".45" stroke-width="1" rx="2"`),
    text(cx + iconShift, y + h / 2 + size * 0.36, label, size, fg),
  );
}

/** A shop window: glass lit warmly from inside, something on display, a transom bar. */
function shopWindow(a, x, y, w, h, frame, contents, B) {
  let s = rect(x - 3, y - 3, w + 6, h + 6, frame, ol(1.4)) + rect(x, y, w, h, shopGlass(a)) + contents;
  s += shadowRect(x, y, w, 3, 0.2);
  s += poly([[x + w * 0.08, y + h], [x + w * 0.38, y], [x + w * 0.5, y], [x + w * 0.2, y + h]], '#fff', ' opacity=".25"');
  s += poly([[x + w * 0.6, y + h], [x + w * 0.8, y], [x + w * 0.85, y], [x + w * 0.65, y + h]], '#fff', ' opacity=".18"');
  s += rect(x, y + h * 0.2, w, 2.2, frame);
  if (w > 50) s += rect(x + w / 2 - 1.2, y + h * 0.2, 2.4, h * 0.8, frame);
  if (B) s += rect(x - 3, y + h + 3, w + 6, B - (y + h + 3), dk(frame, 0.12), ol(1.2)) + rect(x + 2, y + h + 6, w - 4, B - (y + h + 9), 'none', ` stroke="${lt(frame, 0.25)}" stroke-width="1"`);
  a.add(s);
}

function plant(a, x, B) {
  a.add(
    poly([[x - 6, B - 10], [x + 6, B - 10], [x + 4.5, B], [x - 4.5, B]], '#C8704A', ol(1.1)),
    circle(x - 4, B - 14, 5, '#4FAE5E', ol(1)),
    circle(x + 4, B - 14, 5, '#4FAE5E', ol(1)),
    circle(x, B - 19, 6, '#5DC26B', ol(1)),
    circle(x - 2, B - 21, 2, '#9BE3A5'),
  );
}

function shrub(a, x, B, r = 9) {
  a.add(
    circle(x - r * 0.7, B - r * 0.7, r * 0.8, '#3F9A53', ol(1.1)),
    circle(x + r * 0.7, B - r * 0.7, r * 0.8, '#3F9A53', ol(1.1)),
    circle(x, B - r, r, '#4DAF60', ol(1.1)),
    circle(x - r * 0.3, B - r * 1.3, r * 0.3, '#8FD99B'),
  );
}

function paw(cx, cy, s, fill) {
  return (
    `<ellipse cx="${n(cx)}" cy="${n(cy + s * 0.25)}" rx="${n(s * 0.42)}" ry="${n(s * 0.34)}" fill="${fill}"/>` +
    [[-0.42, -0.22], [-0.15, -0.45], [0.15, -0.45], [0.42, -0.22]].map(([dx, dy]) => circle(cx + dx * s, cy + dy * s, s * 0.15, fill)).join('')
  );
}

const heart = (cx, cy, s, fill) =>
  path(`M${n(cx)} ${n(cy + 6 * s)} C ${n(cx - 9 * s)} ${n(cy)}, ${n(cx - 10 * s)} ${n(cy - 6 * s)}, ${n(cx - 6 * s)} ${n(cy - 9 * s)} C ${n(cx - 3 * s)} ${n(cy - 11 * s)}, ${n(cx - 1 * s)} ${n(cy - 9 * s)}, ${n(cx)} ${n(cy - 7 * s)} C ${n(cx + 1 * s)} ${n(cy - 9 * s)}, ${n(cx + 3 * s)} ${n(cy - 11 * s)}, ${n(cx + 6 * s)} ${n(cy - 9 * s)} C ${n(cx + 10 * s)} ${n(cy - 6 * s)}, ${n(cx + 9 * s)} ${n(cy)}, ${n(cx)} ${n(cy + 6 * s)} Z`, fill, ol(1));

function railing(a, x1, x2, top, bottom, color = '#FFFFFF', gap = 6) {
  let s = '';
  for (let x = x1 + 3; x < x2 - 1; x += gap) s += rect(x, top + 2, 1.8, bottom - top - 2, color, ` stroke="${INK}" stroke-width=".5"`);
  s += rect(x1, top, x2 - x1, 3, color, ol(1));
  a.add(s);
}

// ---------- the shops on Main Street (same frame, different fronts) ----------
function shop(file, note, o) {
  const W = 240;
  const H = 200;
  const L = 8;
  const R = 232;
  const B = H - 4;
  const G = B - 92; // ground-floor top
  const U = G - 52; // upper-floor top
  const T = U - 10; // top of the wall
  const a = new Art(file, W, H, note);
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, o.coping ?? '#DCD5CA', o.roof ?? '#A9A39C');
  acUnit(a, 156, T - 9);
  vent(a, 62, T - 10);
  wall(a, L, T, R, B, o.wall(a));
  cornice(a, L, R, T, 10, o.trim);
  band(a, L, R, G - 3, 5, o.trim);
  for (const cx of [52, 120, 188]) win(a, cx - 16, U + 8, 32, 30, { trim: o.winTrim ?? '#FFFFFF', box: o.box, shutter: o.shutter, curtain: o.curtain, lintel: o.lintel });
  sign(a, 120, G + 5, 150, 20, o.name, o.signBg, o.signFg, 13.5);
  const wy = G + 44;
  const wh = 32;
  shopWindow(a, 18, wy, 72, wh, o.frame, o.display(18, wy, 72, wh, 0), B - 4);
  shopWindow(a, 150, wy, 72, wh, o.frame, o.display(150, wy, 72, wh, 1), B - 4);
  door(a, 120, B, 36, 56, o.frame, { glassDoor: true, frame: o.frame, trim: o.trim });
  awning(a, L + 6, R - 6, G + 28, 12, o.awn[0], o.awn[1]);
  foundation(a, L, R, B, 4);
  a.save();
}

shop('store-treats', 'Treat Trail: a red-brick corner shop with a pink awning, jars and a cake in the window.', {
  name: 'Treat Trail',
  wall: (a) => brick(a, '#B5523B'),
  trim: '#F3E9DA',
  signBg: '#5A3426',
  signFg: '#FFE7B8',
  awn: ['#F06A8C', '#FFF4F6'],
  frame: '#5A3B33',
  box: '#7A4A35',
  display: (x, y, w, h, side) => {
    const shelf = y + h * 0.7;
    let s = rect(x + 3, shelf, w - 6, 2.5, '#8A5A3B');
    if (side === 0) {
      ['#FF6F91', '#FFD23F', '#3DDC97', '#5BC8F5'].forEach((c, i) => {
        const jx = x + 8 + i * 16;
        s += rect(jx, shelf - 12, 11, 12, '#FFFFFF', `${ol(0.8)} opacity=".85" rx="2"`) + circle(jx + 5.5, shelf - 5, 3.5, c) + rect(jx - 1, shelf - 14.5, 13, 3, c, ol(0.8));
      });
    } else {
      s += rect(x + 22, shelf - 9, 30, 9, '#FFC2D4', ol(0.9)) + rect(x + 27, shelf - 16, 20, 7, '#FFF1C9', ol(0.9)) + circle(x + 37, shelf - 18.5, 2.6, '#E8344E', ol(0.7));
      s += rect(x + 22, shelf - 5, 30, 1.6, '#FF6F91');
    }
    return s;
  },
});

shop('store-furniture', 'Nook & Nettle: a sage clapboard furniture shop with green shutters, an armchair and a lamp in the window.', {
  name: 'Nook & Nettle',
  wall: (a) => siding(a, '#93B89E'),
  trim: '#FFFFFF',
  signBg: '#2F5D46',
  signFg: '#F7F2E3',
  awn: ['#2F5D46', '#F2EAD3'],
  frame: '#2E3B35',
  shutter: '#2F5D46',
  display: (x, y, w, h, side) => {
    const floor = y + h;
    if (side === 0) {
      return (
        rect(x + 18, floor - 24, 30, 16, '#D9874A', `${ol(0.9)} rx="5"`) +
        rect(x + 14, floor - 14, 38, 9, '#E89A5C', `${ol(0.9)} rx="3"`) +
        rect(x + 12, floor - 18, 8, 14, '#C9763D', `${ol(0.9)} rx="3"`) +
        rect(x + 46, floor - 18, 8, 14, '#C9763D', `${ol(0.9)} rx="3"`) +
        rect(x + 16, floor - 5, 3, 4, INK) + rect(x + 47, floor - 5, 3, 4, INK)
      );
    }
    return (
      circle(x + 22, floor - 22, 9, '#FFE38A', ' opacity=".5"') +
      poly([[x + 15, floor - 30], [x + 29, floor - 30], [x + 32, floor - 20], [x + 12, floor - 20]], '#FFF2C9', ol(0.9)) +
      rect(x + 21, floor - 20, 2, 18, INK) + rect(x + 16, floor - 3, 12, 2, INK) +
      rect(x + 40, floor - 12, 22, 3, '#8A5A3B', ol(0.8)) + rect(x + 42, floor - 9, 2, 8, '#8A5A3B') + rect(x + 58, floor - 9, 2, 8, '#8A5A3B') +
      poly([[x + 47, floor - 12], [x + 55, floor - 12], [x + 54, floor - 18], [x + 48, floor - 18]], '#C8704A', ol(0.7)) + circle(x + 51, floor - 22, 4.5, '#4FAE5E', ol(0.7))
    );
  },
});

shop('store-clothes', 'Thread & Thimble: a lavender stucco boutique with a striped awning, a dress form and a clothes rack in the window.', {
  name: 'Thread & Thimble',
  wall: (a) => vgrad(a, 'stucco', [[0, '#EBD3E6'], [1, '#DDBFD8']]),
  trim: '#FFFFFF',
  signBg: '#6B4C9A',
  signFg: '#FFFFFF',
  awn: ['#8B6CC4', '#FFFFFF'],
  frame: '#3D3350',
  curtain: '#F7A8C4',
  lintel: '#FFFFFF',
  display: (x, y, w, h, side) => {
    const floor = y + h;
    if (side === 0) {
      return (
        path(`M${x + 26} ${floor - 26} C ${x + 24} ${floor - 18}, ${x + 30} ${floor - 16}, ${x + 26} ${floor - 9} H ${x + 46} C ${x + 42} ${floor - 16}, ${x + 48} ${floor - 18}, ${x + 46} ${floor - 26} Z`, '#FF8FB1', ol(0.9)) +
        rect(x + 34, floor - 30, 4, 4, '#E8E0F0', ol(0.7)) + rect(x + 35, floor - 9, 2, 7, INK) + rect(x + 30, floor - 3, 12, 2, INK)
      );
    }
    let s = rect(x + 10, floor - 28, 52, 2, INK);
    ['#5BC8F5', '#FFD23F', '#3DDC97', '#FF6F91'].forEach((c, i) => {
      const sx = x + 13 + i * 12;
      s += path(`M${sx} ${floor - 24} L ${sx + 5} ${floor - 26} L ${sx + 10} ${floor - 24} V ${floor - 10} H ${sx} Z`, c, ol(0.8));
    });
    return s;
  },
});

// ---------- the food shops on Home Lane (same frame) ----------
shop('store-pizza', 'Toasty Paws Pizza: a warm terracotta-brick pizzeria with a red-and-white awning, a pizza on a stand and a glowing oven in the window.', {
  name: 'Toasty Paws Pizza',
  wall: (a) => brick(a, '#C46A45', 'brickPizza'),
  trim: '#FFF1DA',
  signBg: '#7A2E22',
  signFg: '#FFE08A',
  awn: ['#D8322E', '#FFFFFF'],
  frame: '#4A2E25',
  box: '#7A4A35',
  curtain: '#D8322E',
  display: (x, y, w, h, side) => {
    const floor = y + h;
    if (side === 0) {
      // a pizza on a stand
      let s = rect(x + 34, floor - 10, 4, 9, INK) + rect(x + 26, floor - 2, 20, 2, INK);
      s += `<ellipse cx="${n(x + 36)}" cy="${n(floor - 12)}" rx="20" ry="7" fill="#E3A85E"${ol(0.9)}/>`;
      s += `<ellipse cx="${n(x + 36)}" cy="${n(floor - 12.5)}" rx="16" ry="5" fill="#D9452B"/>`;
      s += `<ellipse cx="${n(x + 36)}" cy="${n(floor - 13)}" rx="13" ry="3.8" fill="#FFE59A"/>`;
      for (const [dx, dy] of [[-7, 0], [2, -1.5], [8, 1], [-1, 2]]) s += circle(x + 36 + dx, floor - 13 + dy, 1.8, '#C2362B');
      return s;
    }
    // the oven glowing at the back
    return (
      circle(x + 36, floor - 12, 18, '#FFB347', ' opacity=".35"') +
      path(`M${n(x + 16)} ${n(floor)} V ${n(floor - 12)} A 20 16 0 0 1 ${n(x + 56)} ${n(floor - 12)} V ${n(floor)} Z`, '#B5523B', ol(1)) +
      path(`M${n(x + 27)} ${n(floor)} V ${n(floor - 8)} A 9 8 0 0 1 ${n(x + 45)} ${n(floor - 8)} V ${n(floor)} Z`, '#2A1A14') +
      path(`M${n(x + 30)} ${n(floor)} q 3 -8 6 -3 q 3 -7 6 3 Z`, '#FF8A3D')
    );
  },
});

shop('store-soda', 'Fizz Burrow: a mint stucco soda fountain with a pink-and-white awning, tall fizzy glasses and a cherry-topped float in the window.', {
  name: 'Fizz Burrow',
  wall: (a) => vgrad(a, 'stuccoSoda', [[0, '#A8E6CF'], [1, '#86D3B6']]),
  trim: '#FFFFFF',
  signBg: '#E8487E',
  signFg: '#FFFFFF',
  awn: ['#FF7EB0', '#FFFFFF'],
  frame: '#2E5E58',
  box: '#2E5E58',
  shutter: '#E8487E',
  display: (x, y, w, h, side) => {
    const floor = y + h;
    const glass = (gx, color, top) =>
      poly([[gx - 7, floor - top], [gx + 7, floor - top], [gx + 5, floor - 2], [gx - 5, floor - 2]], '#FFFFFF', `${ol(0.8)} opacity=".9"`) +
      poly([[gx - 6, floor - top + 5], [gx + 6, floor - top + 5], [gx + 4.6, floor - 3], [gx - 4.6, floor - 3]], color) +
      rect(gx + 2, floor - top - 8, 2, 12, '#FF6F91') +
      circle(gx - 2, floor - top + 10, 1.2, '#fff') + circle(gx + 1, floor - top + 15, 1, '#fff');
    if (side === 0) return rect(x + 4, floor - 2, w - 8, 2, '#2E5E58') + glass(x + 18, '#C23B7A', 24) + glass(x + 36, '#B6E35A', 20) + glass(x + 54, '#FF9A2E', 24);
    // a float with whipped cream and a cherry
    return (
      rect(x + 4, floor - 2, w - 8, 2, '#2E5E58') + glass(x + 36, '#6B3A22', 22) +
      `<ellipse cx="${n(x + 36)}" cy="${n(floor - 23)}" rx="9" ry="4" fill="#FFFFFF"${ol(0.8)}/>` +
      circle(x + 36, floor - 28, 3.2, '#E0243A', ol(0.7)) + circle(x + 18, floor - 14, 6, '#FFE14D', ol(0.8)) + circle(x + 56, floor - 12, 5, '#3DBE6A', ol(0.8))
    );
  },
});

// ---------- Main Street ----------
{
  const a = new Art('town-ride-shop', 240, 200, 'Ride Shop: a block-wall garage with a rooftop sign and a half-open roll-up door.');
  const L = 8;
  const R = 232;
  const B = 196;
  const T = 96;
  ground(a, L, R);
  flatRoof(a, L, R, T, 18, '#C9CFD6', '#A3A9B0');
  // rooftop sign on posts
  a.add(rect(58, 50, 4, T - 54, '#7C8794', ol(1)), rect(178, 50, 4, T - 54, '#7C8794', ol(1)), rect(96, 54, 3, T - 60, '#7C8794'), rect(141, 54, 3, T - 60, '#7C8794'));
  sign(a, 120, 18, 170, 36, 'RIDE SHOP', '#1F2A44', '#FFD23F', 19, 8);
  a.add(circle(52, 36, 8, '#2a2a33', ol(1.2)), circle(52, 36, 3.5, '#C9CFD6'));
  for (let x = 42; x <= 198; x += 13) a.add(circle(x, 21.5, 1.4, '#FFE38A'), circle(x, 50.5, 1.4, '#FFE38A'));
  wall(a, L, T, R, B, stone(a, '#D3DAE2'));
  band(a, L, R, T + 4, 7, '#E8553B');
  band(a, L, R, T + 13, 2.5, '#1F2A44');
  // the bay: rolled half up, the shop floor and a wheel inside
  const bx = 76;
  const bw = 88;
  const by = B - 72;
  a.add(rect(bx - 5, by - 5, bw + 10, B - by + 5, '#9AA3AD', ol(1.4)));
  a.add(rect(bx, by, bw, B - by, vgrad(a, 'bay', [[0, '#2c2a3a'], [1, '#4a4658']])));
  a.add(rect(bx, B - 14, bw, 14, '#6B6778'));
  a.add(circle(bx + 30, B - 16, 11, 'none', ' stroke="#9AA3AD" stroke-width="3"'), circle(bx + 62, B - 16, 11, 'none', ' stroke="#9AA3AD" stroke-width="3"'));
  a.add(path(`M${bx + 30} ${B - 16} L ${bx + 44} ${B - 30} H ${bx + 56} L ${bx + 62} ${B - 16}`, 'none', ' stroke="#E8553B" stroke-width="3" stroke-linejoin="round"'));
  a.add(rect(bx, by, bw, 26, '#B7C0CA', ol(1.2)));
  for (let y = by + 4; y < by + 26; y += 4.5) a.add(rect(bx, y, bw, 1.2, '#8E98A3'));
  a.add(rect(bx + bw / 2 - 8, by + 22, 16, 3, '#6B7480'), shadowRect(bx, by + 26, bw, 5, 0.3));
  // showroom windows
  const shopFrame = '#1F2A44';
  shopWindow(a, 18, T + 26, 46, 40, shopFrame, [0, 1, 2].map((i) => `<ellipse cx="41" cy="${T + 60 - i * 7}" rx="15" ry="4.5" fill="#2a2a33" stroke="#555" stroke-width="1"/>`).join(''), B - 4);
  shopWindow(a, 176, T + 26, 46, 40, shopFrame, rect(186, T + 38, 26, 12, '#3DDC97', `${ol(0.9)} rx="2"`) + text(199, T + 47, 'OPEN', 7.5, '#FFFFFF') + rect(198.5, T + 30, 1, 8, INK), B - 4);
  foundation(a, L, bx - 5, B, 4);
  foundation(a, bx + bw + 5, R, B, 4);
  a.add(rect(bx - 5, B - 3, bw + 10, 3, '#C9C2B8', ol(1)));
  a.save();
}

{
  const a = new Art('town-doctor', 240, 200, "Dr. Pebble's Clinic: a bright modern building with a mint stripe, a ribbon window and a heart-and-plus sign.");
  const L = 8;
  const R = 232;
  const B = 196;
  const G = B - 92;
  const U = G - 52;
  const T = U - 10;
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, '#E7ECEB', '#B9C0C2');
  acUnit(a, 36, T - 9);
  acUnit(a, 168, T - 9);
  wall(a, L, T, R, B, vgrad(a, 'render', [[0, '#FAFCFB'], [1, '#E5ECE9']]));
  band(a, L, R, T, 10, '#3DBE8B');
  // ribbon window upstairs
  const rx = 20;
  const rw = 200;
  const ry = U + 6;
  const rh = 30;
  a.add(rect(rx - 3, ry - 3, rw + 6, rh + 6, '#7C8794', ol(1.3)), rect(rx, ry, rw, rh, glass(a)), shadowRect(rx, ry, rw, 3));
  for (let k = 0; k < 6; k++) a.add(poly([[rx + 8 + k * 34, ry + rh], [rx + 20 + k * 34, ry], [rx + 26 + k * 34, ry], [rx + 14 + k * 34, ry + rh]], '#fff', ' opacity=".2"'));
  for (let x = rx + 25; x < rx + rw; x += 25) a.add(rect(x - 1.2, ry, 2.4, rh, '#7C8794'));
  a.add(rect(rx - 5, ry + rh + 3, rw + 10, 3.5, '#C9D1D6', ol(1)));
  band(a, L, R, G - 4, 6, '#3DBE8B');
  // lit sign box, canopy, doors
  a.add(rect(78, G + 7, 84, 22, '#FFFFFF', `${ol(1.4)} rx="4"`), shadowRect(80, G + 29, 80, 2, 0.15));
  a.add(heart(93, G + 18.5, 0.85, '#FF5A6E'), path(`M93 ${G + 13.5} V ${G + 21.5} M89 ${G + 17.5} H 97`, 'none', ' stroke="#fff" stroke-width="2.2" stroke-linecap="round"'));
  a.add(text(128, G + 23, 'Clinic', 14, '#2a2350'));
  door(a, 120, B, 52, 50, '#7C8794', { glassDoor: true, frame: '#7C8794', trim: '#C9D1D6' });
  a.add(rect(68, G + 34, 104, 7, '#E7ECEB', ol(1.3)), shadowRect(72, G + 41, 96, 5, 0.18));
  for (const x of [20, 154]) {
    const wy = G + 42;
    a.add(rect(x - 3, wy - 3, 72, 46, '#7C8794', ol(1.3)), rect(x, wy, 66, 40, glass(a)), shadowRect(x, wy, 66, 3));
    a.add(poly([[x + 8, wy + 40], [x + 26, wy], [x + 34, wy], [x + 16, wy + 40]], '#fff', ' opacity=".22"'));
    a.add(rect(x + 32, wy, 2.4, 40, '#7C8794'), rect(x, wy + 18, 66, 2.4, '#7C8794'));
  }
  plant(a, 14 + 0, B - 4);
  foundation(a, L, R, B, 4, '#B9C4C0');
  a.save();
}

// ---------- Acorn Avenue ----------
{
  const a = new Art('town-post-office', 240, 210, 'Post Office: a red-brick civic building with a columned porch, wide steps, a flag and a mailbox.');
  const L = 8;
  const R = 232;
  const B = 206;
  const G = B - 90;
  const U = G - 54;
  const T = U - 10;
  const stoneC = '#EFE7D8';
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, '#E2DACB', '#A9A39C');
  a.add(rect(203, 4, 2.5, T - 12, '#9AA1AB', ol(0.8)), circle(204.2, 4, 2.2, '#F2C14E', ol(0.8)));
  a.add(poly([[205.5, 7], [230, 9], [230, 23], [205.5, 21]], '#3E6FB8', ol(1)), rect(212, 11, 12, 8, '#FFFFFF', ol(0.6)), path('M212 11 L 218 16 L 224 11', 'none', ' stroke="#3E6FB8" stroke-width="1"'));
  wall(a, L, T, R, B, brick(a, '#A84D3A'));
  cornice(a, L, R, T, 10, stoneC);
  for (const cx of [34, 206]) {
    win(a, cx - 13, U + 10, 26, 32, { lintel: stoneC, sill: stoneC, mullions: 'grid' });
    win(a, cx - 13, G + 22, 26, 40, { lintel: stoneC, sill: stoneC, mullions: 'grid' });
  }
  // porch: shadowed back wall, fanlight, doors, columns, pediment
  a.add(rect(62, U + 18, 116, B - 12 - (U + 18), DARK, ' opacity=".14"'));
  a.add(path(`M100 ${G + 4} A 20 20 0 0 1 140 ${G + 4} Z`, glass(a), ol(1.2)), path(`M120 ${G + 4} V ${G - 16} M106 ${G - 10} L 120 ${G + 4} L 134 ${G - 10}`, 'none', ' stroke="#fff" stroke-width="1.6"'));
  door(a, 120, B - 12, 38, 52, '#2F4C7E', { step: false, double: true, trim: stoneC });
  a.add(rect(56, B - 12, 128, 4, '#D9D1C3', ol(1.1)), rect(50, B - 8, 140, 4, '#D3CABA', ol(1.1)), rect(44, B - 4, 152, 4, '#CCC2B1', ol(1.1)));
  for (const cx of [70, 94, 146, 170]) {
    a.add(rect(cx - 5, U + 18, 10, B - 12 - (U + 18), '#F6F1E7', ol(1.2)));
    a.add(rect(cx - 2.5, U + 24, 1, B - 18 - (U + 24), '#D8CFBF'), rect(cx + 1.5, U + 24, 1, B - 18 - (U + 24), '#D8CFBF'), rect(cx + 3, U + 18, 2, B - 12 - (U + 18), DARK, ' opacity=".12"'));
    a.add(rect(cx - 8, U + 18, 16, 5, stoneC, ol(1.1)), rect(cx - 7, B - 16, 14, 4, stoneC, ol(1.1)));
  }
  a.add(rect(58, U + 2, 124, 16, stoneC, ol(1.3)), text(120, U + 14, 'POST OFFICE', 10.5, '#3E5A8E'), shadowRect(60, U + 18, 120, 2.5));
  a.add(poly([[54, U + 2], [186, U + 2], [120, U - 24]], stoneC, ol(1.4)), poly([[68, U - 1], [172, U - 1], [120, U - 19]], dk(stoneC, 0.06)));
  a.add(rect(112, U - 12, 16, 10, '#FFFFFF', ol(0.9)), path(`M112 ${U - 12} L 120 ${U - 6} L 128 ${U - 12}`, 'none', ` stroke="${INK}" stroke-width=".9"`));
  // mailbox at the corner
  a.add(rect(214, B - 26, 16, 20, '#3E6FB8', `${ol(1.2)} rx="3"`), path(`M214 ${B - 22} A 8 6 0 0 1 230 ${B - 22}`, '#4C7FC8', ol(1)), rect(217, B - 18, 10, 2, INK), rect(216, B - 6, 2.5, 6, INK), rect(225.5, B - 6, 2.5, 6, INK));
  foundation(a, L, 44, B, 6, '#CFC6B5');
  foundation(a, 196, R, B, 6, '#CFC6B5');
  a.save();
}

{
  const a = new Art('town-arcade', 240, 200, 'Arcade: a plum painted-brick hall with a stepped parapet, a bulb-lit marquee and glowing game cabinets in the windows.');
  const L = 8;
  const R = 232;
  const B = 196;
  const G = B - 92;
  const U = G - 52;
  const T = U - 10;
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, '#3A2E62', '#6E6888');
  // stepped parapet in the middle
  a.add(rect(70, T - 26, 100, 27, brick(a, '#4B3A78'), ol(1.4)), rect(66, T - 30, 108, 5, '#2E2350', ol(1.2)));
  a.add(rect(94, T - 38, 52, 9, brick(a, '#4B3A78'), ol(1.2)), rect(91, T - 41, 58, 4, '#2E2350', ol(1.1)));
  a.add(path(`M120 ${T - 22} l 3 6.5 7 .8 -5.2 4.8 1.5 7 -6.3 -3.6 -6.3 3.6 1.5 -7 -5.2 -4.8 7 -.8 Z`, '#FFE066', ` stroke="#FFE066" stroke-width="1" opacity=".95"`));
  wall(a, L, T, R, B, brick(a, '#4B3A78'));
  cornice(a, L, R, T, 10, '#2E2350');
  a.add(rect(L, T + 12, R - L, 2, '#5CF2FF', ' opacity=".9"'));
  for (const cx of [52, 120, 188]) {
    win(a, cx - 16, U + 8, 32, 30, { trim: '#2E2350', mullions: 'v' });
    a.add(rect(cx - 16, U + 8, 32, 11, '#E9E2F6', ' opacity=".85"'), rect(cx - 16, U + 18, 32, 1.4, '#B7A9D6'));
  }
  // marquee with bulbs
  a.add(shadowRect(36, G + 30, 168, 4, 0.25), rect(32, G + 2, 176, 28, '#2E2350', `${ol(1.5)} rx="4"`));
  for (let x = 38; x <= 202; x += 9) a.add(circle(x, G + 6, 1.8, '#FFE066'), circle(x, G + 26, 1.8, '#FFE066'));
  a.add(text(120, G + 22, 'ARCADE', 17, '#FF7AD9', ' stroke="#FF7AD9" stroke-width="3" stroke-opacity=".25" letter-spacing="3"'));
  const cabinets = (x, y, w, h) => {
    let s = rect(x, y, w, h, '#2a2048');
    ['#5CF2FF', '#FFE066', '#FF7AD9'].forEach((c, i) => {
      const cx = x + 8 + i * 21;
      s += rect(cx, y + 8, 14, h - 8, '#3D3366', ol(0.8)) + rect(cx + 2, y + 11, 10, 8, c) + circle(cx + 7, y + 15, 7, c, ' opacity=".25"');
    });
    return s;
  };
  shopWindow(a, 18, G + 44, 72, 32, '#2E2350', cabinets(18, G + 44, 72, 32), B - 4);
  shopWindow(a, 150, G + 44, 72, 32, '#2E2350', cabinets(150, G + 44, 72, 32), B - 4);
  a.add(rect(16, G + 42, 76, 36, 'none', ' stroke="#5CF2FF" stroke-width="1.4" opacity=".8" rx="2"'), rect(148, G + 42, 76, 36, 'none', ' stroke="#5CF2FF" stroke-width="1.4" opacity=".8" rx="2"'));
  door(a, 120, B, 38, 56, '#2E2350', { glassDoor: true, frame: '#2E2350', trim: '#FF7AD9' });
  foundation(a, L, R, B, 4, '#2E2350');
  a.save();
}

{
  const a = new Art('town-job-office', 240, 220, 'Job Office: a three-storey tan-brick office with stone lintels, a canopy and a HIRING card in the window.');
  const L = 10;
  const R = 230;
  const B = 216;
  const G = B - 80;
  const U2 = G - 44;
  const U3 = U2 - 44;
  const T = U3 - 10;
  const stoneC = '#F1E6D2';
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, '#E2D6C0', '#A9A39C');
  acUnit(a, 40, T - 9);
  vent(a, 180, T - 10);
  wall(a, L, T, R, B, brick(a, '#C9A27A'));
  cornice(a, L, R, T, 10, stoneC);
  band(a, L, R, U2 - 3, 4, stoneC);
  band(a, L, R, G - 3, 5, stoneC);
  for (const top of [U3, U2]) for (const cx of [42, 94, 146, 198]) win(a, cx - 14, top + 9, 28, 26, { lintel: stoneC, sill: stoneC, mullions: 'v' });
  a.add(rect(30, G + 9, 24, 14, '#E8B04A', `${ol(1)} rx="2"`), rect(36, G + 5, 12, 5, 'none', ` stroke="${INK}" stroke-width="1.6" rx="2"`));
  sign(a, 128, G + 5, 120, 20, 'Job Office', '#2B4A6F', '#FFFFFF', 13);
  for (const x of [22, 160]) win(a, x, G + 40, 58, 32, { mullions: 'grid', trim: '#4D5866', sill: stoneC });
  a.add(rect(166, G + 46, 26, 13, '#FFFFFF', `${ol(0.8)} rx="1.5"`), text(179, G + 55.5, 'HIRING', 6.5, '#E8553B'));
  door(a, 120, B, 40, 52, '#4D5866', { glassDoor: true, frame: '#4D5866', trim: stoneC });
  a.add(rect(90, G + 30, 60, 6, '#2B4A6F', ol(1.2)), shadowRect(93, G + 36, 54, 4, 0.2));
  foundation(a, L, R, B, 5, '#B8AE9C');
  a.save();
}

{
  const a = new Art('town-adoption', 240, 190, 'Adoption Center: a butter-yellow clapboard house with a hipped roof, a paw-print gable window and a little porch roof.');
  const L = 14;
  const R = 226;
  const B = 186;
  const G = B - 70;
  const T = G - 50;
  const roofC = '#C8643E';
  const wallFill = siding(a, '#F6D776');
  ground(a, L, R);
  wall(a, L, T, R, B, wallFill);
  pitchedRoof(a, L, R, T, 44, roofC, { hip: true, ov: 10 });
  // front gable with a round paw window
  a.add(poly([[84, T + 2], [156, T + 2], [120, T - 34]], wallFill, ol(1.4)));
  a.add(path(`M80 ${T + 4} L 120 ${T - 38} L 160 ${T + 4}`, 'none', ` stroke="${roofC}" stroke-width="6" stroke-linejoin="round"`), path(`M80 ${T + 4} L 120 ${T - 38} L 160 ${T + 4}`, 'none', ` stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"`));
  a.add(circle(120, T - 10, 11, '#FFFFFF', ol(1.3)), circle(120, T - 10, 8, glass(a)), paw(120, T - 9, 11, '#FF8C42'));
  for (const cx of [48, 120, 192]) win(a, cx - 14, T + 10, 28, 28, { shutter: '#2E9C9A', box: '#2E9C9A' });
  sign(a, 120, G - 2, 118, 18, 'Adoption Center', '#2E9C9A', '#FFFFFF', 11, 8);
  a.add(paw(72, G + 7.5, 9, '#FFFFFF'));
  for (const x of [26, 168]) win(a, x, G + 22, 46, 36, { curtain: '#FF9F80', mullions: 'cross' });
  door(a, 120, B, 32, 48, '#2E9C9A', { trim: '#FFFFFF' });
  a.add(poly([[96, G + 22], [144, G + 22], [120, G + 11]], shingles(a, roofC, 'porch'), ol(1.2)), rect(95, G + 21, 50, 4, '#FFFFFF', ol(1)));
  a.add(path(`M100 ${G + 25} l 0 8 l 6 -8 M140 ${G + 25} l 0 8 l -6 -8`, 'none', ` stroke="${INK}" stroke-width="1.6"`));
  lamp(a, 94, G + 30);
  foundation(a, L, R, B, 6);
  shrub(a, 22, B, 8);
  shrub(a, 218, B, 8);
  a.save();
}

{
  const a = new Art('town-real-estate', 240, 180, 'Real Estate office: a slate-blue clapboard cottage office with a dormer, listings in the windows and a SALE sign.');
  const L = 12;
  const R = 228;
  const B = 176;
  const T = 92;
  const roofC = '#5E6A7E';
  const wallFill = siding(a, '#A7C1DD');
  ground(a, L, R);
  wall(a, L, T, R, B, wallFill);
  pitchedRoof(a, L, R, T, 50, roofC, { inset: 6 });
  chimney(a, 184, T - 18, 16, 44, '#A9563F');
  dormer(a, 120, T - 10, 44, 32, wallFill, roofC);
  sign(a, 120, T + 9, 110, 18, 'Real Estate', '#1F3A5F', '#FFD86B', 12);
  const cards = (x, y) =>
    [0, 1, 2]
      .map((i) => {
        const cx = x + 6 + i * 17;
        return rect(cx, y + 12, 14, 18, '#FFFFFF', ol(0.7)) + poly([[cx + 3, y + 20], [cx + 7, y + 16], [cx + 11, y + 20]], '#E8553B') + rect(cx + 4, y + 20, 6, 4, '#5E6A7E') + rect(cx + 3, y + 26, 8, 1.4, '#9AA1AB');
      })
      .join('');
  shopWindow(a, 22, T + 36, 60, 34, '#1F3A5F', cards(22, T + 36), B - 4);
  shopWindow(a, 158, T + 36, 60, 34, '#1F3A5F', cards(158, T + 36), B - 4);
  door(a, 120, B, 32, 48, '#1F3A5F', { trim: '#FFFFFF' });
  lamp(a, 96, T + 40);
  lamp(a, 144, T + 40);
  foundation(a, L, R, B, 4);
  a.add(rect(222, B - 30, 3, 30, '#8A5A3B', ol(0.8)), rect(200, B - 40, 34, 15, '#FFFFFF', `${ol(1.1)} rx="2"`), text(217, B - 29, 'SALE', 9, '#E8553B'));
  a.save();
}

// ---------- homes ----------
{
  const a = new Art('town-house', 240, 200, 'The cottage home: cream clapboard, a shingled roof with a dormer and chimney, shutters, flower boxes and a front porch.');
  const L = 20;
  const R = 220;
  const B = 196;
  const T = 112;
  const roofC = '#8B5A44';
  const wallFill = siding(a, '#F4EBD9');
  ground(a, L, R);
  wall(a, L, T, R, B, wallFill);
  pitchedRoof(a, L, R, T, 56, roofC, { inset: 12, ov: 10 });
  chimney(a, 172, T - 24, 16, 46, '#A9563F');
  dormer(a, 120, T - 12, 42, 30, wallFill, roofC);
  for (const cx of [52, 188]) win(a, cx - 15, T + 22, 30, 32, { shutter: '#4C7FB8', box: '#4C7FB8' });
  // porch
  a.add(rect(72, B - 9, 96, 5, '#CDB79A', ol(1.2)), rect(100, B - 4, 40, 4, '#CFC8BE', ol(1.1)));
  door(a, 120, B - 9, 30, 44, '#D9534F', { step: false });
  railing(a, 74, 102, B - 24, B - 9);
  railing(a, 138, 166, B - 24, B - 9);
  for (const x of [76, 160]) a.add(rect(x, T + 16, 5, B - 9 - (T + 16), '#FFFFFF', ol(1.1)));
  a.add(poly([[68, T + 18], [172, T + 18], [166, T + 6], [74, T + 6]], shingles(a, roofC, 'porch'), ol(1.3)), rect(68, T + 16, 104, 5, '#FFFFFF', ol(1.1)), shadowRect(74, T + 21, 92, 4, 0.18));
  sign(a, 120, T + 24, 40, 13, 'HOME', '#FFFFFF', '#8B5A44', 8.5);
  foundation(a, L, 72, B, 5);
  foundation(a, 168, R, B, 5);
  shrub(a, 30, B, 9);
  shrub(a, 210, B, 9);
  a.save();
}

{
  const a = new Art('town-apartment', 240, 236, 'Maple Court apartments: three storeys of red brick with stone bands, iron balconies, a green canopy and a rooftop water tank.');
  const L = 8;
  const R = 232;
  const B = 232;
  const G = B - 70;
  const U2 = G - 50;
  const U3 = U2 - 50;
  const T = U3 - 10;
  const stoneC = '#E8DCC8';
  ground(a, L, R);
  flatRoof(a, L, R, T, 20, '#D9CDB8', '#A9A39C');
  // water tank on legs
  const tx = 164;
  a.add(rect(tx + 3, T - 22, 2.5, 18, '#6B5040'), rect(tx + 29, T - 22, 2.5, 18, '#6B5040'), path(`M${tx + 4} ${T - 8} L ${tx + 31} ${T - 20} M${tx + 31} ${T - 8} L ${tx + 4} ${T - 20}`, 'none', ' stroke="#6B5040" stroke-width="1.2"'));
  a.add(rect(tx, T - 44, 35, 22, '#A9764E', `${ol(1.3)} rx="2"`), rect(tx, T - 38, 35, 1.6, '#6B5040'), rect(tx, T - 30, 35, 1.6, '#6B5040'), poly([[tx - 2, T - 44], [tx + 37, T - 44], [tx + 17.5, T - 54]], '#7A5A44', ol(1.2)));
  vent(a, 50, T - 10);
  wall(a, L, T, R, B, brick(a, '#9C4A3C'));
  cornice(a, L, R, T, 10, stoneC);
  band(a, L, R, U2 - 3, 4, stoneC);
  band(a, L, R, G - 3, 5, stoneC);
  for (const top of [U3, U2]) {
    for (const cx of [48, 120, 192]) {
      win(a, cx - 15, top + 8, 30, 32, { lintel: stoneC, sill: stoneC, mullions: 'cross', curtain: cx === 120 ? '#F7E3A8' : undefined });
      if (cx !== 120) a.add(rect(cx - 15, top + 8, 30, 10, '#F4EEE2', ' opacity=".7"'));
    }
    a.add(rect(96, top + 42, 48, 4, '#BFB3A0', ol(1.1)), shadowRect(98, top + 46, 44, 3, 0.2));
    railing(a, 97, 143, top + 28, top + 42, '#2E2A3A', 5);
  }
  sign(a, 120, G + 3, 84, 16, 'Maple Court', '#2F5D46', '#F7F2E3', 10.5);
  door(a, 120, B, 36, 46, '#2F3B2F', { glassDoor: true, frame: '#2F3B2F', trim: stoneC });
  awning(a, 90, 150, G + 22, 10, '#2F5D46', '#2F5D46');
  lamp(a, 86, G + 34);
  lamp(a, 154, G + 34);
  for (const cx of [34, 206]) win(a, cx - 14, G + 18, 28, 32, { lintel: stoneC, sill: stoneC });
  foundation(a, L, R, B, 6, '#BDB5AA');
  a.save();
}

{
  const a = new Art('town-house-seaside', 360, 210, 'Seaside home: an aqua clapboard beach house up on pilings, with a hipped metal roof, a wide white deck and stairs.');
  const L = 22;
  const R = 338;
  const B = 206;
  const D = B - 34; // deck level
  const T = D - 112;
  ground(a, L, R);
  // under the deck: lattice and pilings
  const lattice = a.def('lattice', `<pattern id="lattice" width="10" height="10" patternUnits="userSpaceOnUse">${rect(0, 0, 10, 10, '#5F6E78')}<path d="M0 0 L10 10 M10 0 L0 10" stroke="#E9EEF0" stroke-width="1.6"/></pattern>`);
  a.add(rect(L, D, R - L, B - D, lattice, ol(1.2)));
  for (let x = L; x <= R - 8; x += 52) a.add(rect(x, D, 9, B - D, '#C9B48F', ol(1.1)));
  a.add(rect(R - 9, D, 9, B - D, '#C9B48F', ol(1.1)));
  wall(a, L, T, R, D, siding(a, '#BFE3EC'));
  pitchedRoof(a, L, R, T, 42, '#B8C4CC', { hip: true, ov: 14, metal: true, id: 'tin' });
  band(a, L, R, T + 56, 4, '#FFFFFF');
  for (const cx of [62, 128, 232, 298]) win(a, cx - 17, T + 14, 34, 30, { mullions: 'v' });
  a.add(circle(180, T + 28, 13, 'none', ' stroke="#FFFFFF" stroke-width="6"'), circle(180, T + 28, 13, 'none', ' stroke="#E8553B" stroke-width="6" stroke-dasharray="10.2 10.2"'), circle(180, T + 28, 16, 'none', ol(1)), circle(180, T + 28, 10, 'none', ol(1)));
  for (const x of [40, 222]) win(a, x, D - 50, 98, 42, { mullions: 'grid', sillShadow: false });
  sign(a, 180, D - 72, 44, 13, 'HOME', '#FFFFFF', '#2F8FB0', 8.5);
  door(a, 180, D - 4, 30, 50, '#2F8FB0', { step: false });
  // deck, railing, stairs
  a.add(rect(L - 8, D - 4, R - L + 16, 7, '#D9C3A0', ol(1.3)));
  railing(a, L - 6, 154, D - 22, D - 4);
  railing(a, 206, R + 6, D - 22, D - 4);
  for (let i = 0; i < 5; i++) a.add(rect(156 - i * 2, D + 3 + i * 6.6, 48 + i * 4, 6.6, '#E2CFAE', ol(1)));
  a.add(rect(150, D + 3, 4, B - D - 3, '#FFFFFF', ol(1)), rect(206, D + 3, 4, B - D - 3, '#FFFFFF', ol(1)));
  a.save();
}

{
  const a = new Art('town-house-mushroom', 300, 230, 'Mushroom home: a stucco stem house under a big spotted cap, with an arched door, flower boxes and a little mushroom shed.');
  const B = 226;
  const capFill = a.def('cap', `<radialGradient id="cap" cx=".38" cy=".25" r=".8"><stop offset="0" stop-color="#FF7F6E"/><stop offset=".6" stop-color="#E5484B"/><stop offset="1" stop-color="#B5323C"/></radialGradient>`);
  const shedFill = a.def('shedcap', `<radialGradient id="shedcap" cx=".38" cy=".25" r=".8"><stop offset="0" stop-color="#FFC56B"/><stop offset="1" stop-color="#E08A2E"/></radialGradient>`);
  const stucco = vgrad(a, 'stemwall', [[0, '#FFF6E2'], [1, '#EBDDBE']]);
  ground(a, 20, 284);
  // chimney pipe (the cap hides its foot)
  a.add(rect(208, 4, 12, 40, '#9AA1AB', ol(1.2)), rect(205, 2, 18, 5, '#7C8794', ol(1.1)));
  // the stem house
  const stem = `M66 ${B} V 132 Q 66 118 80 118 H 220 Q 234 118 234 132 V ${B} Z`;
  a.add(path(stem, stucco, ol(1.6)), path(stem, wallShade(a)), path(stem, sideShade(a)));
  // the cap, its gills and spots
  a.add(path('M12 128 C 12 44, 86 6, 150 6 C 214 6, 288 44, 288 128 Q 150 146 12 128 Z', capFill, ol(1.8)));
  a.add(path('M26 130 Q 150 150 274 130 L 264 137 Q 150 158 36 137 Z', '#E9CFA6', ol(1.3)), shadowRect(66, 140, 168, 6, 0.18));
  for (let x = 48; x <= 252; x += 12) a.add(path(`M${x} ${n(132 + Math.sin(((x - 26) / 248) * Math.PI) * 8)} l 0 4`, 'none', ' stroke="#C9A97E" stroke-width="1"'));
  for (const [cx, cy, rx, ry] of [[74, 66, 15, 11], [150, 32, 17, 10], [224, 62, 14, 10], [112, 102, 9, 7], [192, 104, 10, 7], [38, 106, 7, 6], [262, 102, 7, 6]]) {
    a.add(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#FFFFFF" stroke="${INK}" stroke-width="1"/>`, `<ellipse cx="${cx}" cy="${cy + ry * 0.35}" rx="${rx * 0.8}" ry="${ry * 0.45}" fill="#E8E2EE" opacity=".8"/>`);
  }
  // windows, door, lamps, sign
  for (const cx of [100, 200]) win(a, cx - 17, 156, 34, 30, { box: '#7E57C2', mullions: 'cross' });
  sign(a, 150, 146, 44, 13, 'HOME', '#FFD23F', '#5A3426', 8.5);
  a.add(rect(126, B - 4, 48, 4, '#CFC8BE', ol(1.1)));
  a.add(path(`M131.5 ${B - 4} V 182 A 18.5 18.5 0 0 1 168.5 182 V ${B - 4} Z`, '#FFFFFF', ol(1.3)), path(`M135 ${B - 4} V 182 A 15 15 0 0 1 165 182 V ${B - 4} Z`, '#7E57C2', ol(1.2)));
  a.add(circle(150, 184, 6, glass(a), ol(1)), rect(149.2, 178, 1.6, 12, '#FFFFFF'), circle(160, 202, 2.2, '#F2C14E', ol(0.8)));
  lamp(a, 122, 172);
  lamp(a, 178, 172);
  foundation(a, 66, 234, B, 6);
  // the little shed mushroom in front on the right
  a.add(path(`M250 ${B} V 182 Q 250 176 256 176 H 268 Q 274 176 274 182 V ${B} Z`, stucco, ol(1.3)), path(`M255 ${B} V 198 A 7 7 0 0 1 269 198 V ${B} Z`, '#9A6A43', ol(1)));
  a.add(path('M236 184 C 236 160, 250 150, 262 150 C 274 150, 290 160, 290 184 Q 262 192 236 184 Z', shedFill, ol(1.4)), circle(252, 164, 4.5, '#FFFFFF', ol(0.8)), circle(272, 170, 3.5, '#FFFFFF', ol(0.8)));
  // picket fence on the left
  for (let x = 6; x <= 52; x += 8) a.add(path(`M${x} ${B} V ${B - 16} l 3 -4 l 3 4 V ${B} Z`, '#FFFFFF', ol(1)));
  a.add(rect(4, B - 12, 52, 3, '#FFFFFF', ol(0.9)));
  a.save();
}

// ---------- scenery buildings ----------
{
  const a = new Art('town-deco-rowhouses', 240, 220, 'Three joined town houses in brick, blue clapboard and buttercup stucco, each with a stoop and a bay window.');
  const B = 216;
  const houses = [
    { x: 2, top: 70, fill: brick(a, '#A64B3B', 'brickA'), trim: '#F1E6D2', door: '#2F5D46', roof: 'flat' },
    { x: 80, top: 98, fill: siding(a, '#86ADCF', 'sidingB'), trim: '#FFFFFF', door: '#E8553B', roof: 'pitched' },
    { x: 158, top: 84, fill: vgrad(a, 'stuccoC', [[0, '#F3DFAE'], [1, '#E6CC92']]), trim: '#FFFFFF', door: '#6B4C9A', roof: 'flat' },
  ];
  ground(a, 2, 238);
  for (const h of houses) {
    const L = h.x;
    const R = h.x + 80;
    if (h.roof === 'flat') flatRoof(a, L, R, h.top, 14, '#D9D2C7', '#A9A39C');
    wall(a, L, h.top, R, B, h.fill);
    if (h.roof === 'flat') cornice(a, L, R, h.top, 8, h.trim);
    else pitchedRoof(a, L, R, h.top, 30, '#5E6A7E', { ov: 2, inset: 4, id: 'slateB' });
    const floors = h.roof === 'flat' ? [h.top + 16, h.top + 60] : [h.top + 12, h.top + 52];
    for (const y of floors) for (const wx of [L + 12, L + 46]) win(a, wx, y, 22, 28, { trim: h.trim, mullions: 'cross' });
    // bay window, stoop, door
    a.add(rect(L + 6, B - 52, 36, 4, h.trim, ol(1)), rect(L + 8, B - 48, 32, 30, h.trim, ol(1.2)), rect(L + 11, B - 45, 26, 24, glass(a)), rect(L + 23, B - 45, 2, 24, h.trim), rect(L + 6, B - 18, 36, 4, h.trim, ol(1)));
    door(a, L + 59, B - 10, 20, 38, h.door, { step: false, trim: h.trim });
    for (let i = 0; i < 3; i++) a.add(rect(L + 47 - i * 2, B - 10 + i * 3.4, 24 + i * 4, 3.4, '#CFC8BE', ol(0.9)));
    foundation(a, L, L + 44, B, 14, '#BDB5AA');
  }
  a.save();
}

{
  const a = new Art('town-deco-clocktower', 120, 240, 'Town clock tower: a stone base with an arched door, a brick shaft, a clock face, an open belfry and a slate spire.');
  const B = 236;
  const stoneFill = stone(a, '#C9C0AE');
  ground(a, 16, 104);
  // spire and belfry
  a.add(poly([[22, 44], [98, 44], [60, 4]], shingles(a, '#5E6A7E'), ol(1.5)), poly([[22, 44], [98, 44], [60, 4]], roofLight(a)), circle(60, 4, 2.5, '#F2C14E', ol(0.8)));
  a.add(rect(20, 42, 80, 5, '#EFE7D8', ol(1.2)));
  a.add(rect(28, 47, 64, 26, stoneFill, ol(1.4)));
  for (const x of [36, 64]) a.add(path(`M${x} 70 V 58 A 10 10 0 0 1 ${x + 20} 58 V 70 Z`, '#2c2a3a', ol(1.2)));
  a.add(path('M46 70 V 62 Q 46 56, 50 56 Q 54 56, 54 62 V 70 Z', '#C9A44A', ' opacity=".9"'));
  a.add(rect(22, 72, 76, 5, '#EFE7D8', ol(1.2)));
  // clock stage
  a.add(rect(26, 77, 68, 40, stoneFill, ol(1.4)), circle(60, 97, 17, '#FFFDF5', ol(1.6)), circle(60, 97, 13.5, 'none', ` stroke="${INK}" stroke-width=".8" opacity=".5"`));
  for (let k = 0; k < 12; k++) {
    const ang = (k / 12) * Math.PI * 2;
    a.add(rect(60 + Math.sin(ang) * 13.5 - 0.8, 97 - Math.cos(ang) * 13.5 - 0.8, 1.6, 1.6, INK));
  }
  a.add(path('M60 97 L 51 92 M60 97 L 66 86', 'none', ` stroke="${INK}" stroke-width="2.2" stroke-linecap="round"`), circle(60, 97, 1.8, INK));
  a.add(rect(22, 117, 76, 5, '#EFE7D8', ol(1.2)), shadowRect(26, 122, 68, 2.5));
  // shaft and base
  wall(a, 30, 122, 90, 176, brick(a, '#B86B4B'));
  a.add(path('M55 160 V 140 A 5 5 0 0 1 65 140 V 160 Z', glass(a), ol(1.2)));
  a.add(rect(20, 174, 80, 5, '#EFE7D8', ol(1.2)));
  wall(a, 20, 179, 100, B, stoneFill);
  a.add(path(`M46 ${B} V ${B - 30} A 14 14 0 0 1 74 ${B - 30} V ${B} Z`, '#6E4A35', ol(1.4)), rect(59.2, B - 42, 1.6, 42, '#4E3426'), circle(56, B - 20, 1.8, '#F2C14E'), circle(64, B - 20, 1.8, '#F2C14E'));
  a.save();
}

console.log('Drew the town buildings.');
