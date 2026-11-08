// npm run gen:art
//
// Makes sure every species, item, room and minigame has art and a manifest entry.
// - Missing files get a simple generated placeholder SVG.
// - Existing files and existing manifest entries are NEVER overwritten, so custom art is safe.
// Run it again after adding items, species or rooms to the data files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'server', 'data');
const assetsDir = path.join(root, 'client', 'public', 'assets');
const manifestPath = path.join(assetsDir, 'sprites', 'manifest.json');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const items = readJson(path.join(dataDir, 'items.json'));
const species = readJson(path.join(dataDir, 'species.json'));
const rooms = readJson(path.join(dataDir, 'rooms.json'));
const vehicles = readJson(path.join(dataDir, 'vehicles.json'));
const manifest = existsSync(manifestPath) ? readJson(manifestPath) : {};
for (const key of ['species', 'items', 'rooms', 'vehicles', 'games', 'ui']) manifest[key] ??= {};

const INK = '#2a2350';
const svg = (inner, viewBox = '0 0 64 64', strokeWidth = 3) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n` +
  `  <g stroke="${INK}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round">\n` +
  inner
    .trim()
    .split('\n')
    .map((l) => `    ${l.trim()}`)
    .join('\n') +
  `\n  </g>\n</svg>\n`;
/** A tile with no outline group (patterns). */
const plain = (inner, viewBox) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n${inner
    .trim()
    .split('\n')
    .map((l) => `  ${l.trim()}`)
    .join('\n')}\n</svg>\n`;

const PALETTE = ['#FFD23F', '#F15BB5', '#5EE6A8', '#5BC8F5', '#B18CF2', '#FF8A65', '#FF8C42'];
function hashColor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ---------- item icons (most are 64x64; some furniture uses its own shape) ----------
const shapes = {
  puff: () => `
    <circle cx="22" cy="38" r="12" fill="#FF9F45"/>
    <circle cx="42" cy="38" r="12" fill="#FF9F45"/>
    <circle cx="32" cy="26" r="13" fill="#FFB067"/>
    <path d="M32 13 C 30 6, 36 4, 40 7 C 36 8, 34 10, 32 13 Z" fill="#6BCB77"/>
    <circle cx="28" cy="22" r="3" fill="#fff" stroke="none" opacity=".7"/>`,
  cracker: () => `
    <circle cx="23" cy="23" r="11" fill="#F2C46D"/>
    <circle cx="41" cy="23" r="11" fill="#F2C46D"/>
    <circle cx="23" cy="41" r="11" fill="#F2C46D"/>
    <circle cx="41" cy="41" r="11" fill="#F2C46D"/>
    <circle cx="32" cy="32" r="8" fill="#F2C46D" stroke="none"/>
    <circle cx="23" cy="23" r="1.8" fill="${INK}" stroke="none"/>
    <circle cx="41" cy="23" r="1.8" fill="${INK}" stroke="none"/>
    <circle cx="23" cy="41" r="1.8" fill="${INK}" stroke="none"/>
    <circle cx="41" cy="41" r="1.8" fill="${INK}" stroke="none"/>`,
  berry: () => `
    <path d="M32 16 C 32 10, 34 7, 37 5" fill="none"/>
    <path d="M33 14 C 38 6, 48 8, 50 12 C 44 15, 38 16, 33 14 Z" fill="#6BCB77"/>
    <circle cx="32" cy="38" r="19" fill="#9EC9FF"/>
    <ellipse cx="25" cy="31" rx="5" ry="3.5" fill="#fff" stroke="none" opacity=".8"/>
    <circle cx="40" cy="44" r="1.6" fill="${INK}" stroke="none"/>
    <circle cx="33" cy="48" r="1.6" fill="${INK}" stroke="none"/>`,
  mug: () => `
    <path d="M22 14 C 20 10, 24 8, 22 4 M32 14 C 30 10, 34 8, 32 4" fill="none" stroke-width="2.5"/>
    <path d="M45 30 C 56 30, 56 46, 45 46" fill="none" stroke-width="4"/>
    <path d="M12 22 H 48 V 46 C 48 54, 42 58, 36 58 H 24 C 18 58, 12 54, 12 46 Z" fill="#FF8C42"/>
    <ellipse cx="30" cy="22" rx="18" ry="5" fill="#C98A4B"/>
    <circle cx="22" cy="40" r="4" fill="#fff" stroke="none" opacity=".6"/>
    <circle cx="30" cy="46" r="2.5" fill="#fff" stroke="none" opacity=".6"/>`,
  tart: () => `
    <ellipse cx="32" cy="42" rx="26" ry="13" fill="#E6A85C"/>
    <ellipse cx="32" cy="37" rx="24" ry="11" fill="#F0BF79"/>
    <ellipse cx="32" cy="36" rx="17" ry="7.5" fill="#FFD23F"/>
    <ellipse cx="26" cy="34" rx="5" ry="2" fill="#fff" stroke="none" opacity=".8"/>`,
  dumpling: () => `
    <path d="M14 30 C 14 22, 22 18, 26 18 C 32 18, 36 24, 36 30 Z" fill="#FFF4E0"/>
    <path d="M30 30 C 30 20, 38 16, 42 16 C 48 16, 52 22, 52 30 Z" fill="#FFF4E0"/>
    <path d="M20 21 L22 27 M26 19 L26 26 M38 19 L39 26 M44 18 L43 25" fill="none" stroke-width="2"/>
    <path d="M6 30 H 58 C 58 46, 46 56, 32 56 C 18 56, 6 46, 6 30 Z" fill="#5BC8F5"/>
    <path d="M14 40 H 50" fill="none" stroke="#fff" stroke-opacity=".7"/>`,
  pie: () => `
    <ellipse cx="32" cy="42" rx="27" ry="13" fill="#D9893B"/>
    <ellipse cx="32" cy="36" rx="25" ry="12" fill="#E8A85A"/>
    <path d="M18 30 L24 44 M30 26 L36 47 M42 26 L46 40 M12 38 H 52 M16 31 H 48" fill="none" stroke-width="2.5"/>
    <circle cx="27" cy="36" r="2.5" fill="#8E44AD" stroke="none"/>
    <circle cx="40" cy="34" r="2.5" fill="#8E44AD" stroke="none"/>`,
  sundae: () => `
    <path d="M16 34 H 48 L 40 54 H 24 Z" fill="#E8F7FF"/>
    <circle cx="24" cy="30" r="9" fill="#FFB3DF"/>
    <circle cx="40" cy="30" r="9" fill="#B4F5D6"/>
    <circle cx="32" cy="20" r="9" fill="#FFF1B8"/>
    <path d="M32 6 L34 10 L38 10.5 L35 13 L36 17 L32 15 L28 17 L29 13 L26 10.5 L30 10 Z" fill="#FFD23F" stroke-width="2"/>`,
  ball: () => `
    <path d="M10 50 H 18 M8 42 H 14" fill="none" stroke-width="2.5"/>
    <circle cx="36" cy="32" r="19" fill="#A7A2C3"/>
    <ellipse cx="29" cy="25" rx="6" ry="4" fill="#fff" stroke="none" opacity=".7"/>
    <circle cx="42" cy="38" r="3" fill="#8C86AE" stroke="none"/>
    <circle cx="34" cy="42" r="2" fill="#8C86AE" stroke="none"/>
    <path d="M24 58 Q36 54 48 58" fill="none" stroke-width="2.5"/>`,
  yarn: () => `
    <path d="M22 42 C 12 48, 16 56, 8 58" fill="none" stroke="#F15BB5" stroke-width="3.5"/>
    <circle cx="36" cy="30" r="18" fill="#F15BB5"/>
    <path d="M22 22 C 30 30, 42 32, 52 28 M20 32 C 30 40, 42 42, 50 38 M30 13 C 26 24, 28 38, 36 47" fill="none" stroke-width="2"/>`,
  turnip: () => `
    <path d="M30 18 C 24 8, 18 6, 14 8 C 18 12, 24 16, 30 18 Z M34 18 C 40 8, 46 6, 50 8 C 46 12, 40 16, 34 18 Z M32 18 L32 8" fill="#6BCB77"/>
    <path d="M32 18 C 50 18, 54 36, 46 46 C 40 54, 34 54, 32 60 C 30 54, 24 54, 18 46 C 10 36, 14 18, 32 18 Z" fill="#F4E9FF"/>
    <path d="M17 32 C 20 22, 44 22, 47 32 C 40 28, 24 28, 17 32 Z" fill="#B18CF2" stroke="none"/>
    <circle cx="27" cy="38" r="2" fill="${INK}" stroke="none"/>
    <circle cx="37" cy="38" r="2" fill="${INK}" stroke="none"/>
    <path d="M29 44 Q32 47 35 44" fill="none" stroke-width="2"/>`,
  kite: () => `
    <path d="M32 50 C 28 54, 36 56, 30 62" fill="none" stroke-width="2"/>
    <path d="M27 54 L32 55 L28 58 Z M33 59 L37 58 L35 62 Z" fill="#F15BB5" stroke-width="2"/>
    <path d="M32 4 L52 24 L32 50 L12 24 Z" fill="#FFD23F"/>
    <path d="M32 4 V 50 M12 24 H 52" fill="none" stroke-width="2.5"/>
    <path d="M32 4 L52 24 L32 24 Z" fill="#FF8C42" stroke="none" opacity=".6"/>`,
  top: () => `
    <path d="M32 6 V 16" fill="none" stroke-width="4"/>
    <path d="M14 30 C 14 20, 50 20, 50 30 C 50 38, 40 48, 32 58 C 24 48, 14 38, 14 30 Z" fill="#5EE6A8"/>
    <path d="M15 32 C 24 37, 40 37, 49 32" fill="none" stroke-width="2.5"/>
    <path d="M18 40 C 26 44, 38 44, 46 40" fill="none" stroke="#fff" stroke-width="3"/>`,
  moon: () => `
    <path d="M42 8 C 22 10, 10 26, 14 42 C 18 56, 36 62, 52 52 C 36 52, 24 40, 28 26 C 30 18, 36 12, 42 8 Z" fill="#FFE27A"/>
    <path d="M22 36 Q25 39 28 36" fill="none" stroke-width="2.5"/>
    <ellipse cx="24" cy="44" rx="4" ry="2.5" fill="#FF6FA5" stroke="none" opacity=".6"/>`,
  mat: () => `
    <rect x="6" y="26" width="52" height="22" rx="7" fill="#E9C46A"/>
    <path d="M16 28 V 46 M26 28 V 46 M36 28 V 46 M46 28 V 46" fill="none" stroke="#C9A040" stroke-width="2.5"/>
    <path d="M6 48 L2 54 M58 48 L62 54 M6 26 L2 22 M58 26 L62 22" fill="none" stroke-width="2"/>`,
  hammock: () => `
    <path d="M8 12 V 58 M56 12 V 58" fill="none" stroke="#9C6B43" stroke-width="5"/>
    <path d="M8 22 C 18 50, 46 50, 56 22 C 46 36, 18 36, 8 22 Z" fill="#6BCB77"/>
    <path d="M14 30 C 26 40, 38 40, 50 30" fill="none" stroke="#3E9B52" stroke-width="2"/>`,
  bed: () => `
    <rect x="6" y="20" width="10" height="36" rx="3" fill="#B07A55"/>
    <rect x="6" y="38" width="52" height="14" rx="3" fill="#B07A55"/>
    <path d="M14 38 C 14 30, 20 28, 24 30 C 26 24, 34 24, 36 30 C 40 26, 48 28, 48 32 C 54 30, 58 34, 56 38 Z" fill="#fff"/>
    <ellipse cx="20" cy="32" rx="6" ry="4" fill="#C2ECFF"/>
    <path d="M10 52 V 58 M54 52 V 58" fill="none" stroke-width="4"/>`,
  stool: () => `
    <path d="M24 36 H 40 L 42 58 H 22 Z" fill="#FFF4E0"/>
    <path d="M6 36 C 6 16, 58 16, 58 36 Z" fill="#FF5A5F"/>
    <circle cx="20" cy="27" r="4" fill="#fff" stroke="none"/>
    <circle cx="36" cy="22" r="3.5" fill="#fff" stroke="none"/>
    <circle cx="46" cy="30" r="3" fill="#fff" stroke="none"/>`,
  lamp: () => `
    <circle cx="32" cy="32" r="10" fill="#FFF1B8" stroke="none" opacity=".9"/>
    <path d="M32 34 V 54" fill="none" stroke-width="4"/>
    <ellipse cx="32" cy="56" rx="14" ry="4" fill="#9C6B43"/>
    <path d="M12 28 C 12 10, 52 10, 52 28 Z" fill="#B07A55"/>
    <path d="M16 22 H 48 M20 16 H 44" fill="none" stroke="#7D5235" stroke-width="2"/>
    <path d="M30 10 C 30 6, 34 6, 34 4" fill="none"/>
    <circle cx="32" cy="32" r="4" fill="#FFD23F"/>`,
  fern: () => `
    <path d="M32 36 C 30 22, 22 12, 10 10 M32 36 C 34 20, 42 12, 54 12 M32 36 C 32 24, 32 14, 32 6 M32 36 C 26 30, 16 28, 8 30 M32 36 C 38 30, 48 28, 56 30" fill="none" stroke="#3E9B52" stroke-width="5"/>
    <path d="M18 36 H 46 L 42 58 H 22 Z" fill="#E0603A"/>
    <rect x="16" y="34" width="32" height="7" rx="3" fill="#FF8A65"/>`,
  table: () => `
    <path d="M10 26 V 48 C 10 56, 54 56, 54 48 V 26" fill="#9C6B43"/>
    <ellipse cx="32" cy="26" rx="22" ry="9" fill="#E6B17A"/>
    <ellipse cx="32" cy="26" rx="14" ry="5.5" fill="none" stroke="#B07A55" stroke-width="2"/>
    <ellipse cx="32" cy="26" rx="6" ry="2.5" fill="none" stroke="#B07A55" stroke-width="2"/>
    <path d="M10 50 L4 56 M54 50 L60 56" fill="none" stroke-width="3"/>`,
  rug: () => `
    <rect x="4" y="16" width="56" height="34" rx="5" fill="#fff"/>
    <rect x="4" y="16" width="19" height="17" fill="#FFB3DF" stroke="none"/>
    <rect x="23" y="16" width="18" height="17" fill="#B4F5D6" stroke="none"/>
    <rect x="41" y="16" width="19" height="17" fill="#C2ECFF" stroke="none"/>
    <rect x="4" y="33" width="19" height="17" fill="#FFF1B8" stroke="none"/>
    <rect x="23" y="33" width="18" height="17" fill="#E2D4FF" stroke="none"/>
    <rect x="41" y="33" width="19" height="17" fill="#FFC49A" stroke="none"/>
    <rect x="4" y="16" width="56" height="34" rx="5" fill="none"/>
    <path d="M23 16 V 50 M41 16 V 50 M4 33 H 60" fill="none" stroke-width="2" stroke-dasharray="3 3"/>`,
  shelf: () => `
    <rect x="8" y="6" width="48" height="54" rx="4" fill="#A7A2C3"/>
    <path d="M8 32 H 56" fill="none"/>
    <rect x="14" y="12" width="7" height="20" fill="#F15BB5" stroke-width="2"/>
    <rect x="21" y="14" width="7" height="18" fill="#FFD23F" stroke-width="2"/>
    <rect x="30" y="11" width="6" height="21" fill="#5BC8F5" stroke-width="2"/>
    <rect x="16" y="38" width="8" height="22" fill="#5EE6A8" stroke-width="2"/>
    <rect x="26" y="40" width="6" height="20" fill="#FF8A65" stroke-width="2"/>
    <rect x="38" y="44" width="12" height="16" rx="3" fill="#B18CF2" stroke-width="2"/>`,
  sofa: () => ({
    viewBox: '0 0 96 64',
    inner: `
    <rect x="8" y="14" width="80" height="30" rx="12" fill="#F15BB5"/>
    <rect x="20" y="36" width="56" height="18" rx="7" fill="#FF8FCF"/>
    <path d="M48 38 V 53" fill="none" stroke-width="2.5"/>
    <rect x="3" y="30" width="20" height="26" rx="9" fill="#E04AA0"/>
    <rect x="73" y="30" width="20" height="26" rx="9" fill="#E04AA0"/>
    <path d="M12 56 V 62 M84 56 V 62" fill="none" stroke-width="4"/>
    <ellipse cx="30" cy="24" rx="8" ry="3" fill="#fff" stroke="none" opacity=".5"/>`,
  }),
  armchair: () => `
    <rect x="12" y="10" width="40" height="34" rx="12" fill="#5BC8F5"/>
    <rect x="18" y="36" width="28" height="16" rx="6" fill="#94D4F4"/>
    <rect x="6" y="30" width="14" height="24" rx="6" fill="#3BA9DB"/>
    <rect x="44" y="30" width="14" height="24" rx="6" fill="#3BA9DB"/>
    <path d="M12 54 V 60 M52 54 V 60" fill="none" stroke-width="4"/>`,
  chest: () => `
    <path d="M22 18 C 20 10, 30 8, 32 14" fill="none" stroke="#F15BB5" stroke-width="3"/>
    <circle cx="42" cy="14" r="7" fill="#FFD23F"/>
    <rect x="6" y="26" width="52" height="30" rx="4" fill="#C98A4B"/>
    <path d="M4 26 C 4 16, 60 16, 60 26 Z" fill="#B07A55"/>
    <path d="M6 36 H 58" fill="none" stroke="#9C6B43" stroke-width="2.5"/>
    <rect x="28" y="30" width="8" height="10" rx="2" fill="#FFD23F"/>`,
  fishbowl: () => ({
    viewBox: '0 0 48 64',
    inner: `
    <path d="M14 56 H 34 L 38 62 H 10 Z" fill="#B07A55"/>
    <path d="M12 14 C 2 22, 2 46, 12 54 H 36 C 46 46, 46 22, 36 14 Z" fill="#DDF4FF"/>
    <path d="M6 30 C 14 34, 34 34, 42 30 C 44 40, 40 50, 36 54 H 12 C 8 50, 4 40, 6 30 Z" fill="#94D4F4" stroke="none"/>
    <path d="M12 14 C 2 22, 2 46, 12 54 H 36 C 46 46, 46 22, 36 14 Z" fill="none"/>
    <ellipse cx="24" cy="14" rx="12" ry="3" fill="#fff"/>
    <path d="M18 42 C 22 36, 30 36, 32 42 C 30 48, 22 48, 18 42 Z M32 42 L38 38 V 46 Z" fill="#FF8C42" stroke-width="2"/>
    <circle cx="22" cy="41" r="1.2" fill="${INK}" stroke="none"/>
    <circle cx="14" cy="26" r="2" fill="#fff" stroke-width="1.5"/>`,
  }),
  scratchpost: () => ({
    viewBox: '0 0 40 64',
    inner: `
    <rect x="4" y="54" width="32" height="8" rx="3" fill="#B07A55"/>
    <rect x="14" y="14" width="12" height="40" fill="#E9C46A"/>
    <path d="M14 20 L26 24 M14 28 L26 32 M14 36 L26 40 M14 44 L26 48" fill="none" stroke="#C9A040" stroke-width="2"/>
    <rect x="6" y="8" width="28" height="8" rx="3" fill="#B07A55"/>
    <path d="M30 16 V 26" fill="none" stroke-width="1.5"/>
    <circle cx="30" cy="29" r="4" fill="#F15BB5" stroke-width="2"/>`,
  }),
  cushion: () => ({
    viewBox: '0 0 64 40',
    inner: `
    <ellipse cx="32" cy="24" rx="28" ry="12" fill="#FFB067"/>
    <ellipse cx="32" cy="20" rx="24" ry="9" fill="#FFC48A" stroke="none"/>
    <circle cx="32" cy="21" r="3" fill="#E08A3C"/>`,
  }),
  roundrug: () => `
    <circle cx="32" cy="32" r="28" fill="#B18CF2"/>
    <circle cx="32" cy="32" r="20" fill="#E2D4FF" stroke-width="2"/>
    <circle cx="32" cy="32" r="11" fill="#FFB3DF" stroke-width="2"/>`,
  window: () => `
    <circle cx="32" cy="32" r="28" fill="#B07A55"/>
    <circle cx="32" cy="32" r="22" fill="#C2ECFF"/>
    <path d="M18 38 C 18 32, 26 32, 28 34 C 30 28, 40 28, 42 34 C 46 32, 50 36, 48 40 Z" fill="#fff" stroke="none"/>
    <path d="M32 10 V 54 M10 32 H 54" fill="none" stroke="#B07A55" stroke-width="4"/>
    <circle cx="32" cy="32" r="22" fill="none"/>`,
  painting: () => ({
    viewBox: '0 0 64 32',
    inner: `
    <rect x="3" y="3" width="58" height="26" rx="2" fill="#C98A4B"/>
    <rect x="8" y="7" width="48" height="18" fill="#FFF4D6" stroke-width="2"/>
    <path d="M20 25 V 16 M32 25 V 13 M44 25 V 17" fill="none" stroke="#3E9B52" stroke-width="2"/>
    <circle cx="20" cy="15" r="4" fill="#FFD23F" stroke-width="2"/>
    <circle cx="32" cy="12" r="4.5" fill="#FFD23F" stroke-width="2"/>
    <circle cx="44" cy="16" r="4" fill="#FFD23F" stroke-width="2"/>
    <circle cx="32" cy="12" r="1.6" fill="#9C6B43" stroke="none"/>`,
  }),
  clock: () => ({
    viewBox: '0 0 32 64',
    inner: `
    <path d="M16 36 V 52" fill="none" stroke-width="2"/>
    <circle cx="16" cy="54" r="4" fill="#FFD23F" stroke-width="2"/>
    <path d="M3 18 L16 4 L29 18 V 38 H 3 Z" fill="#C98A4B"/>
    <circle cx="16" cy="25" r="8" fill="#FFF4D6" stroke-width="2"/>
    <path d="M16 25 V 20 M16 25 L19 27" fill="none" stroke-width="2"/>
    <circle cx="16" cy="12" r="2.5" fill="#5BC8F5" stroke-width="1.5"/>`,
  }),
  plantshelf: () => ({
    viewBox: '0 0 64 32',
    inner: `
    <rect x="3" y="20" width="58" height="6" rx="2" fill="#C98A4B"/>
    <path d="M14 20 V 30 M50 20 V 30" fill="none" stroke-width="2"/>
    <path d="M10 20 H 22 L 20 10 H 12 Z" fill="#E0603A" stroke-width="2"/>
    <path d="M40 20 H 54 L 52 8 H 42 Z" fill="#5BC8F5" stroke-width="2"/>
    <path d="M16 10 C 14 4, 10 4, 8 6 M16 10 C 18 4, 22 4, 24 6 M12 20 C 8 26, 10 30, 6 31" fill="none" stroke="#3E9B52" stroke-width="2.5"/>
    <path d="M47 8 C 45 2, 42 2, 40 4 M47 8 C 49 2, 52 2, 54 4 M52 20 C 56 26, 54 30, 58 31" fill="none" stroke="#3E9B52" stroke-width="2.5"/>`,
  }),
  bunting: () => ({
    viewBox: '0 0 96 32',
    inner: `
    <path d="M2 6 C 30 16, 66 16, 94 6" fill="none" stroke-width="2"/>
    <path d="M8 8 L18 11 L12 26 Z" fill="#F15BB5" stroke-width="2"/>
    <path d="M24 12 L35 13 L29 28 Z" fill="#FFD23F" stroke-width="2"/>
    <path d="M42 13 L54 13 L48 29 Z" fill="#5BC8F5" stroke-width="2"/>
    <path d="M61 13 L72 12 L67 28 Z" fill="#5EE6A8" stroke-width="2"/>
    <path d="M78 11 L88 8 L84 26 Z" fill="#B18CF2" stroke-width="2"/>`,
  }),
  cap: () => `
    <path d="M32 10 V 4" fill="none" stroke-width="4"/>
    <path d="M8 40 C 8 18, 56 18, 56 40 Z" fill="#9C6B43"/>
    <path d="M14 30 L22 38 M22 22 L36 38 M34 20 L50 36 M46 24 L36 34 M30 20 L16 34" fill="none" stroke="#7D5235" stroke-width="2"/>
    <rect x="6" y="38" width="52" height="8" rx="4" fill="#B07A55"/>`,
  crown: () => `
    <ellipse cx="32" cy="38" rx="24" ry="10" fill="none" stroke="#6BCB77" stroke-width="5"/>
    ${[[12, 34], [32, 28], [52, 34], [22, 46], [42, 46]]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7.5" fill="#fff"/><circle cx="${x}" cy="${y}" r="3.5" fill="#FFD23F" stroke-width="2"/>`)
      .join('\n')}`,
  tallhat: (c = '#6C5CE7') => `
    <path d="M16 46 C 22 30, 24 14, 40 6 C 36 16, 42 30, 48 46 Z" fill="${c}"/>
    <ellipse cx="32" cy="48" rx="26" ry="8" fill="${c}"/>
    <path d="M28 22 L29.5 25 L33 25.4 L30.4 27.6 L31.2 31 L28 29.2 L24.8 31 L25.6 27.6 L23 25.4 L26.5 25 Z" fill="#FFD23F" stroke-width="1.6"/>
    <circle cx="38" cy="36" r="2.5" fill="#FFD23F" stroke="none"/>`,
  sweater: (c = '#FF8C42') => `
    <path d="M22 8 L8 16 L4 30 L14 33 L16 26 V 58 H 48 V 26 L50 33 L60 30 L56 16 L42 8 C 40 13, 24 13, 22 8 Z" fill="${c}"/>
    <path d="M17.5 34 H 46.5 M17.5 44 H 46.5" fill="none" stroke="#FFD23F" stroke-width="5" stroke-linecap="butt"/>`,
  raincoat: () => `
    <path d="M22 8 L8 18 L6 34 L15 35 L16 28 L14 58 H 50 L48 28 L49 35 L58 34 L56 18 L42 8 C 40 14, 24 14, 22 8 Z" fill="#FFD23F"/>
    <path d="M32 14 V 58" fill="none" stroke-width="2.5"/>
    <circle cx="36" cy="26" r="2.2" fill="${INK}" stroke="none"/>
    <circle cx="36" cy="38" r="2.2" fill="${INK}" stroke="none"/>
    <circle cx="36" cy="50" r="2.2" fill="${INK}" stroke="none"/>`,
  boots: () => `
    <path d="M8 14 H 24 V 44 H 30 C 34 44, 34 54, 30 54 H 8 Z" fill="#F15BB5"/>
    <path d="M34 14 H 50 V 44 H 56 C 60 44, 60 54, 56 54 H 34 Z" fill="#F15BB5"/>
    <path d="M8 20 H 24 M34 20 H 50" fill="none" stroke="#fff" stroke-width="3"/>`,
  sneakers: (c = '#5BC8F5') => `
    <path d="M6 30 C 6 22, 16 20, 22 24 C 28 28, 36 30, 44 32 C 54 34, 58 40, 58 44 H 6 Z" fill="${c}"/>
    <rect x="4" y="44" width="56" height="8" rx="4" fill="#fff"/>
    <path d="M18 26 L22 32 M24 28 L28 34 M30 30 L33 35" fill="none" stroke="#fff" stroke-width="2.5"/>`,
  plate: (c) => `
    <ellipse cx="32" cy="44" rx="26" ry="10" fill="#fff"/>
    <circle cx="32" cy="34" r="14" fill="${c}"/>
    <ellipse cx="27" cy="29" rx="4" ry="2.5" fill="#fff" stroke="none" opacity=".7"/>`,
  star: (c) => `
    <path d="M32 6 L39 22 L56 23 L43 35 L47 52 L32 43 L17 52 L21 35 L8 23 L25 22 Z" fill="${c}"/>`,
  box: (c) => `
    <path d="M8 22 L32 10 L56 22 V 48 L32 58 L8 48 Z" fill="${c}"/>
    <path d="M8 22 L32 34 L56 22 M32 34 V 58" fill="none"/>`,
};

const RULES = {
  food: [
    [/puff/, 'puff'],
    [/cracker|biscuit|cookie/, 'cracker'],
    [/berry|fruit|apple|plum/, 'berry'],
    [/soup|stew|mug/, 'mug'],
    [/tart|cake/, 'tart'],
    [/dumpling/, 'dumpling'],
    [/pie/, 'pie'],
    [/sundae|ice/, 'sundae'],
  ],
  toy: [
    [/pebble|ball/, 'ball'],
    [/yarn/, 'yarn'],
    [/turnip|squeak/, 'turnip'],
    [/kite/, 'kite'],
    [/top/, 'top'],
    [/moon|plush/, 'moon'],
  ],
  furniture: [
    [/plant_shelf/, 'plantshelf'],
    [/round_rug/, 'roundrug'],
    [/mat\b|_mat/, 'mat'],
    [/hammock/, 'hammock'],
    [/bed/, 'bed'],
    [/sofa|couch/, 'sofa'],
    [/armchair/, 'armchair'],
    [/stool|chair/, 'stool'],
    [/lamp|lantern/, 'lamp'],
    [/fern|plant/, 'fern'],
    [/table/, 'table'],
    [/rug/, 'rug'],
    [/shelf|book/, 'shelf'],
    [/chest|box/, 'chest'],
    [/fish/, 'fishbowl'],
    [/scratch/, 'scratchpost'],
    [/cushion|pillow/, 'cushion'],
    [/window/, 'window'],
    [/painting|picture/, 'painting'],
    [/clock/, 'clock'],
    [/bunting|garland/, 'bunting'],
  ],
  clothing: [
    [/cap/, 'cap'],
    [/crown/, 'crown'],
    [/hat/, 'tallhat'],
    [/sweater|shirt/, 'sweater'],
    [/coat|rain/, 'raincoat'],
    [/boot/, 'boots'],
    [/sneaker|shoe/, 'sneakers'],
  ],
};

const FALLBACK = { food: 'plate', toy: 'star', furniture: 'box' };
const CLOTHING_FALLBACK = { hat: 'tallhat', shirt: 'sweater', shoes: 'sneakers' };

function render(shape) {
  return typeof shape === 'string' ? svg(shape) : svg(shape.inner, shape.viewBox);
}

function slugOf(item) {
  return item.id.slice(item.id.indexOf('.') + 1);
}

function itemSvg(item) {
  if (item.category === 'decor') return decorIcon(item);
  const rule = RULES[item.category]?.find(([re]) => re.test(slugOf(item)));
  if (rule) return render(shapes[rule[1]]());
  const color = hashColor(item.id);
  const shape = item.category === 'clothing' ? CLOTHING_FALLBACK[item.slot] : FALLBACK[item.category];
  return render(shapes[shape ?? 'box'](color));
}

// ---------- decor: repeating 40x40 tiles + a swatch icon for the shop ----------
const DECOR = {
  buttercup: `<rect width="40" height="40" fill="#FFF4C2"/><rect x="5" width="10" height="40" fill="#FFE27A"/><rect x="25" width="10" height="40" fill="#FFE27A"/><rect x="9" width="2" height="40" fill="#fff" opacity=".6"/>`,
  polka: `<rect width="40" height="40" fill="#FFD6EC"/><circle cx="10" cy="10" r="4.5" fill="#FFA6D5"/><circle cx="30" cy="30" r="4.5" fill="#FFA6D5"/><circle cx="30" cy="10" r="2" fill="#fff"/><circle cx="10" cy="30" r="2" fill="#fff"/>`,
  leafy: `<rect width="40" height="40" fill="#E4F8E9"/><path d="M20 0 C 12 10, 28 20, 20 30 C 16 35, 20 38, 20 40" fill="none" stroke="#6BCB77" stroke-width="2"/><path d="M19 9 C 12 6, 8 10, 8 14 C 13 15, 17 13, 19 9 Z M21 22 C 28 19, 32 23, 32 27 C 27 28, 23 26, 21 22 Z" fill="#8EDB9A"/>`,
  starry: `<rect width="40" height="40" fill="#3B3F8F"/><path d="M10 6 l1.5 3 3 .5 -2.2 2 .6 3 -2.9 -1.5 -2.9 1.5 .6 -3 -2.2 -2 3 -.5 z" fill="#FFE27A"/><circle cx="30" cy="12" r="1.3" fill="#fff"/><circle cx="24" cy="30" r="1.8" fill="#FFE27A"/><circle cx="6" cy="30" r="1" fill="#fff"/><path d="M33 26 l1 2 2 .3 -1.5 1.4 .4 2 -1.9 -1 -1.9 1 .4 -2 -1.5 -1.4 2 -.3 z" fill="#fff"/>`,
  honey: `<rect width="40" height="40" fill="#E8B46A"/><rect y="19" width="40" height="2" fill="#C98A4B"/><rect y="39" width="40" height="1" fill="#C98A4B"/><rect x="24" width="2" height="20" fill="#C98A4B"/><rect x="8" y="20" width="2" height="20" fill="#C98A4B"/><path d="M4 8 h12 M30 28 h8" stroke="#F3C987" stroke-width="2"/>`,
  checker: `<rect width="40" height="40" fill="#FFFFFF"/><rect width="20" height="20" fill="#B4F5D6"/><rect x="20" y="20" width="20" height="20" fill="#B4F5D6"/>`,
  carpet: `<rect width="40" height="40" fill="#D9C8FF"/><circle cx="8" cy="8" r="1.4" fill="#C5B0F5"/><circle cx="28" cy="18" r="1.4" fill="#C5B0F5"/><circle cx="16" cy="32" r="1.4" fill="#C5B0F5"/><circle cx="36" cy="36" r="1.4" fill="#E9DFFF"/>`,
  grass: `<rect width="40" height="40" fill="#9BE08C"/><path d="M6 14 l2 -6 2 6 M24 8 l2 -6 2 6 M14 32 l2 -6 2 6 M32 28 l2 -6 2 6" fill="none" stroke="#6BC25C" stroke-width="2" stroke-linejoin="round"/>`,
};

function decorTileContent(item) {
  const key = Object.keys(DECOR).find((k) => slugOf(item).includes(k));
  if (key) return DECOR[key];
  const c = hashColor(item.id);
  return `<rect width="40" height="40" fill="${c}"/><circle cx="20" cy="20" r="6" fill="#fff" opacity=".4"/>`;
}

function decorTile(item) {
  return plain(decorTileContent(item), '0 0 40 40');
}

function decorIcon(item) {
  // A rounded swatch showing the pattern; <pattern> ids are fine because this is shown as an <img>.
  return plain(
    `<defs><pattern id="p" width="20" height="20" patternUnits="userSpaceOnUse"><g transform="scale(.5)">${decorTileContent(item)}</g></pattern></defs>
     <rect x="4" y="4" width="56" height="56" rx="12" fill="url(#p)" stroke="${INK}" stroke-width="3"/>
     ${item.surface === 'floor' ? `<path d="M4 46 H 60" stroke="${INK}" stroke-width="2" opacity=".25"/>` : `<path d="M4 18 H 60" stroke="${INK}" stroke-width="2" opacity=".25"/>`}`,
    '0 0 64 64',
  );
}

// ---------- clothing as worn (drawn to fit the shared animal body layout) ----------
const WORN = {
  // Hats: 100x60, brim along the bottom.
  cap: () => [`
    <path d="M50 18 C 50 10, 56 6, 62 4" fill="none" stroke-width="5"/>
    <path d="M14 48 C 14 16, 86 16, 86 48 Z" fill="#9C6B43"/>
    <path d="M24 34 L34 46 M34 24 L52 46 M50 22 L70 44 M68 26 L54 40 M44 22 L26 40" fill="none" stroke="#7D5235" stroke-width="2.5"/>
    <rect x="8" y="42" width="84" height="13" rx="6.5" fill="#B07A55"/>`, '0 0 100 60'],
  crown: () => [`
    <path d="M8 50 C 30 40, 70 40, 92 50" fill="none" stroke="#6BCB77" stroke-width="6"/>
    ${[[12, 47], [31, 41], [50, 39], [69, 41], [88, 47]]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#fff"/><circle cx="${x}" cy="${y}" r="4" fill="#FFD23F" stroke-width="2"/>`)
      .join('\n')}`, '0 0 100 60'],
  tallhat: (c = '#6C5CE7') => [`
    <path d="M24 50 C 36 34, 40 14, 66 4 C 58 18, 62 34, 76 50 Z" fill="${c}"/>
    <ellipse cx="50" cy="51" rx="44" ry="8" fill="${c}"/>
    <path d="M48 24 l2 4 4.5 .6 -3.3 3 .8 4.4 -4 -2.2 -4 2.2 .8 -4.4 -3.3 -3 4.5 -.6 z" fill="#FFD23F" stroke-width="2"/>
    <circle cx="60" cy="38" r="3" fill="#FFD23F" stroke="none"/>
    <circle cx="62" cy="8" r="5" fill="#FFD23F" stroke-width="2"/>`, '0 0 100 60'],
  // Shirts: 100x56, the body spans x 22-78.
  sweater: (c = '#FF8C42') => [`
    <path d="M30 3 L12 11 L3 27 L17 33 L23 25 V 54 H 77 V 25 L83 33 L97 27 L88 11 L70 3 C 64 10, 36 10, 30 3 Z" fill="${c}"/>
    <path d="M24.5 30 H 75.5 M24.5 42 H 75.5" fill="none" stroke="#FFD23F" stroke-width="6" stroke-linecap="butt"/>
    <path d="M30 3 C 36 10, 64 10, 70 3" fill="none" stroke="#FFD23F" stroke-width="3"/>
    <path d="M23 50 H 77" fill="none" stroke-width="2" opacity=".4"/>`, '0 0 100 56'],
  raincoat: () => [`
    <path d="M30 3 L12 12 L4 29 L18 34 L23 26 L21 54 H 79 L77 26 L82 34 L96 29 L88 12 L70 3 C 64 11, 36 11, 30 3 Z" fill="#FFD23F"/>
    <path d="M30 3 L50 16 L70 3" fill="none" stroke-width="2.5"/>
    <path d="M50 16 V 54" fill="none" stroke-width="2.5"/>
    <circle cx="56" cy="26" r="2.6" fill="${INK}" stroke="none"/>
    <circle cx="56" cy="38" r="2.6" fill="${INK}" stroke="none"/>
    <circle cx="56" cy="49" r="2.6" fill="${INK}" stroke="none"/>`, '0 0 100 56'],
  // Shoes: a pair, 100x34, centered on x=25 and x=75 (the two feet).
  boots: () => [`
    ${[0, 50]
      .map(
        (dx) => `<path d="M${13 + dx} 2 H ${35 + dx} V 18 H ${41 + dx} C ${47 + dx} 18, ${47 + dx} 30, ${41 + dx} 30 H ${9 + dx} C ${7 + dx} 30, ${7 + dx} 22, ${13 + dx} 20 Z" fill="#F15BB5"/>
    <path d="M${13 + dx} 8 H ${35 + dx}" fill="none" stroke="#fff" stroke-width="3"/>`,
      )
      .join('\n')}`, '0 0 100 34'],
  sneakers: (c = '#5BC8F5') => [`
    ${[0, 50]
      .map(
        (dx) => `<path d="M${6 + dx} 22 C ${6 + dx} 12, ${16 + dx} 8, ${24 + dx} 12 C ${30 + dx} 15, ${38 + dx} 16, ${42 + dx} 19 C ${46 + dx} 21, ${46 + dx} 25, ${46 + dx} 26 H ${6 + dx} Z" fill="${c}"/>
    <rect x="${4 + dx}" y="25" width="44" height="7" rx="3.5" fill="#fff"/>
    <path d="M${18 + dx} 13 L${21 + dx} 18 M${24 + dx} 14 L${27 + dx} 19" fill="none" stroke="#fff" stroke-width="2.4"/>`,
      )
      .join('\n')}`, '0 0 100 34'],
};

function wornSvg(item) {
  const rule = RULES.clothing.find(([re]) => re.test(slugOf(item)));
  const key = rule?.[1] ?? CLOTHING_FALLBACK[item.slot];
  const [inner, viewBox] = WORN[key](rule ? undefined : hashColor(item.id));
  return svg(inner, viewBox, 3.5);
}

// ---------- default room looks (used until the player applies wallpaper/flooring) ----------
const ROOM_LOOKS = {
  living: {
    wall: `<rect width="40" height="40" fill="#FFF1DC"/><path d="M0 20 L20 0 L40 20 L20 40 Z" fill="none" stroke="#F6DFC0" stroke-width="2"/>`,
    floor: `<rect width="40" height="40" fill="#E2B279"/><rect y="19" width="40" height="2" fill="#C99558"/><rect x="28" width="2" height="20" fill="#C99558"/><rect x="12" y="20" width="2" height="20" fill="#C99558"/>`,
  },
  bed: {
    wall: `<rect width="40" height="40" fill="#DDEFFF"/><circle cx="10" cy="12" r="1.8" fill="#fff"/><circle cx="30" cy="28" r="1.8" fill="#fff"/><circle cx="28" cy="8" r="1" fill="#B9DCF7"/>`,
    floor: `<rect width="40" height="40" fill="#F4DDE8"/><circle cx="10" cy="10" r="1.3" fill="#EAC8D8"/><circle cx="30" cy="30" r="1.3" fill="#EAC8D8"/>`,
  },
  kitchen: {
    wall: `<rect width="40" height="40" fill="#FFFFFF"/><path d="M0 20 H 40 M20 0 V 40" stroke="#BDEFD7" stroke-width="2"/><rect width="40" height="40" fill="none" stroke="#BDEFD7" stroke-width="2"/>`,
    floor: `<rect width="40" height="40" fill="#FFFFFF"/><rect width="20" height="20" fill="#FFD6B8"/><rect x="20" y="20" width="20" height="20" fill="#FFD6B8"/>`,
  },
  garden: {
    // Full-height wall: sky plus a fence; repeats sideways only.
    wall: `<rect width="40" height="120" fill="#BDE8FF"/><path d="M0 0 H 40 V 50 H 0 Z" fill="#A9E0FF"/><path d="M6 30 C 6 24, 14 24, 15 27 C 17 22, 26 22, 27 28 C 31 27, 34 30, 32 33 H 6 Z" fill="#fff"/><rect x="0" y="86" width="40" height="6" fill="#F3D2A2" stroke="${INK}" stroke-width="1.5"/><path d="M14 120 V 74 L20 68 L26 74 V 120 Z" fill="#FBE3BE" stroke="${INK}" stroke-width="2"/>`,
    floor: DECOR.grass,
    wallFit: 'full',
  },
};

function roomLook(roomType) {
  const key = Object.keys(ROOM_LOOKS).find((k) => roomType.id.includes(k));
  return ROOM_LOOKS[key ?? 'living'];
}

// ---------- minigame sprites ----------
const MATCH_TILES = {
  bone: `<path d="M18 26 C 10 20, 14 10, 22 14 C 24 8, 34 10, 32 18 L 46 32 C 54 30, 56 40, 50 42 C 54 50, 44 54, 42 46 L 28 32 C 20 34, 12 30, 18 26 Z" fill="#FFF8E7"/>`,
  fish: `<path d="M10 32 C 18 18, 40 16, 48 32 C 40 48, 18 46, 10 32 Z" fill="#5BC8F5"/><path d="M48 32 L58 22 V 42 Z" fill="#5BC8F5"/><circle cx="20" cy="29" r="2.5" fill="${INK}" stroke="none"/><path d="M30 24 C 34 30, 34 36, 30 40" fill="none" stroke-width="2"/>`,
  carrot: `<path d="M22 22 L44 50 C 46 54, 42 56, 40 54 L16 28 C 12 22, 18 18, 22 22 Z" fill="#FF9F45"/><path d="M18 22 C 14 12, 18 8, 22 12 M20 20 C 22 10, 28 8, 28 14 M18 24 C 10 20, 8 26, 14 28" fill="none" stroke="#3E9B52" stroke-width="3.5"/><path d="M26 34 l4 -2 M32 42 l4 -2" fill="none" stroke-width="2"/>`,
  cookie: `<circle cx="32" cy="32" r="21" fill="#D9A066"/><circle cx="24" cy="26" r="3" fill="#6B4226" stroke="none"/><circle cx="38" cy="24" r="2.6" fill="#6B4226" stroke="none"/><circle cx="34" cy="38" r="3" fill="#6B4226" stroke="none"/><circle cx="22" cy="40" r="2.2" fill="#6B4226" stroke="none"/>`,
  berry: `<path d="M32 18 C 46 18, 52 30, 44 44 C 40 52, 34 56, 32 56 C 30 56, 24 52, 20 44 C 12 30, 18 18, 32 18 Z" fill="#FF5A6E"/><path d="M22 18 C 26 12, 30 16, 32 18 C 34 12, 40 12, 42 18 C 38 22, 26 22, 22 18 Z" fill="#6BCB77"/><circle cx="26" cy="30" r="1.4" fill="#FFE27A" stroke="none"/><circle cx="36" cy="32" r="1.4" fill="#FFE27A" stroke="none"/><circle cx="30" cy="42" r="1.4" fill="#FFE27A" stroke="none"/><circle cx="40" cy="42" r="1.4" fill="#FFE27A" stroke="none"/>`,
  cheese: `<path d="M8 44 L52 22 C 56 26, 58 34, 56 44 Z" fill="#FFD23F"/><path d="M8 44 H 56 V 50 H 8 Z" fill="#F5B82E"/><circle cx="40" cy="36" r="3" fill="#F5B82E" stroke="none"/><circle cx="26" cy="40" r="2" fill="#F5B82E" stroke="none"/>`,
};

const RUNNER = {
  log: [`<rect x="4" y="12" width="56" height="24" rx="10" fill="#B07A55"/><ellipse cx="52" cy="24" rx="7" ry="12" fill="#E6B17A"/><ellipse cx="52" cy="24" rx="3" ry="6" fill="none" stroke="#B07A55" stroke-width="2"/><path d="M14 18 H 32 M18 30 H 38" fill="none" stroke="#8C5B3A" stroke-width="2"/>`, '0 0 64 40'],
  rock: [`<path d="M6 42 C 4 28, 14 12, 30 10 C 46 8, 60 22, 58 42 Z" fill="#A7A2C3"/><path d="M18 22 C 24 16, 30 16, 34 18" fill="none" stroke="#fff" stroke-width="3" opacity=".6"/><path d="M38 30 l6 4 M26 34 l4 3" fill="none" stroke="#7F7AA0" stroke-width="2"/>`, '0 0 64 44'],
  bush: [`<path d="M6 46 C 2 34, 10 24, 20 26 C 22 14, 38 10, 44 20 C 54 18, 62 30, 58 46 Z" fill="#6BCB77"/><circle cx="22" cy="34" r="3" fill="#FF5A6E" stroke-width="1.5"/><circle cx="40" cy="28" r="3" fill="#FF5A6E" stroke-width="1.5"/><circle cx="48" cy="38" r="3" fill="#FF5A6E" stroke-width="1.5"/>`, '0 0 64 48'],
  coin: [`<circle cx="16" cy="16" r="13" fill="#FFD23F"/><circle cx="16" cy="16" r="8.5" fill="#FFE27A" stroke="#E8A317" stroke-width="2"/><path d="M16 11.5 l1.4 2.8 3.1 .4 -2.3 2.1 .6 3.1 -2.8 -1.5 -2.8 1.5 .6 -3.1 -2.3 -2.1 3.1 -.4 z" fill="#E8A317" stroke="none"/>`, '0 0 32 32'],
};

// ---------- species fallback (200x200, recolorable) ----------
const speciesSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <g stroke="${INK}" stroke-width="5" stroke-linejoin="round">
    <ellipse cx="82" cy="188" rx="15" ry="9" style="fill:var(--pet-main, #ccc)"/>
    <ellipse cx="118" cy="188" rx="15" ry="9" style="fill:var(--pet-main, #ccc)"/>
    <path d="M70 188 C 64 162, 74 132, 100 132 C 126 132, 136 162, 130 188 Z" style="fill:var(--pet-main, #ccc)"/>
    <circle cx="100" cy="88" r="44" style="fill:var(--pet-main, #ccc)"/>
  </g>
  <ellipse cx="82" cy="88" rx="8" ry="10" fill="${INK}"/>
  <ellipse cx="118" cy="88" rx="8" ry="10" fill="${INK}"/>
  <path d="M92 106 Q100 114 108 106" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
</svg>
`;

const DEFAULT_ANCHORS = {
  hat: { x: 50, y: 17, width: 44 },
  shirt: { x: 50, y: 79, width: 58 },
  shoes: { x: 50, y: 94, width: 36 },
};

// ---------- write ----------
const created = [];

function ensureFile(rel, contents) {
  const full = path.join(assetsDir, rel);
  if (existsSync(full)) return;
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, contents);
  created.push(rel);
}

for (const s of species) {
  const src = manifest.species[s.id]?.src ?? `species/${s.id}.svg`;
  ensureFile(src, speciesSvg());
  manifest.species[s.id] ??= { src, colorMode: 'tint', anchors: DEFAULT_ANCHORS };
}

for (const item of items) {
  const entry = (manifest.items[item.id] ??= { src: `items/${item.id}.svg` });
  ensureFile(entry.src, itemSvg(item));
  if (item.category === 'clothing') {
    entry.worn ??= `items/worn/${item.id}.svg`;
    ensureFile(entry.worn, wornSvg(item));
  }
  if (item.category === 'decor') {
    entry.tile ??= `decor/${item.id}.svg`;
    ensureFile(entry.tile, decorTile(item));
  }
}

for (const room of rooms) {
  const look = roomLook(room);
  const entry = (manifest.rooms[room.id] ??= {
    wall: `rooms/${room.id}-wall.svg`,
    floor: `rooms/${room.id}-floor.svg`,
    ...(look.wallFit ? { wallFit: look.wallFit } : {}),
  });
  ensureFile(entry.wall, plain(look.wall, look.wallFit === 'full' ? '0 0 40 120' : '0 0 40 40'));
  ensureFile(entry.floor, plain(look.floor, '0 0 40 40'));
}

manifest.games.match3 ??= { tiles: Object.keys(MATCH_TILES).map((k) => `games/treat-${k}.svg`) };
for (const [k, inner] of Object.entries(MATCH_TILES)) ensureFile(`games/treat-${k}.svg`, svg(inner, '0 0 64 64', 3));
manifest.games.runner ??= {
  obstacles: ['games/runner-log.svg', 'games/runner-rock.svg', 'games/runner-bush.svg'],
  coin: 'games/runner-coin.svg',
};
for (const [k, [inner, viewBox]] of Object.entries(RUNNER)) ensureFile(`games/runner-${k}.svg`, svg(inner, viewBox, 3));

// Vehicles come in two layers so a pet can sit inside: back (wheels, seat), the pet, then front.
const vehicleBack = (c) =>
  svg(
    `<rect x="70" y="58" width="100" height="40" rx="12" fill="#fff"/>
     <circle cx="62" cy="128" r="22" fill="#3F3B52"/><circle cx="182" cy="128" r="22" fill="#3F3B52"/>
     <circle cx="62" cy="128" r="8" fill="${c}"/><circle cx="182" cy="128" r="8" fill="${c}"/>`,
    '0 0 240 160',
    4,
  );
const vehicleFront = (c) =>
  svg(
    `<path d="M24 110 C 24 96, 34 90, 48 90 H 196 C 210 90, 220 98, 220 110 V 126 H 204 C 204 114, 194 106, 182 106 C 170 106, 160 114, 160 126 H 84 C 84 114, 74 106, 62 106 C 50 106, 40 114, 40 126 H 24 Z" fill="${c}"/>
     <path d="M44 98 H 196" fill="none" stroke="#fff" stroke-opacity=".7"/>`,
    '0 0 240 160',
    4,
  );
for (const v of vehicles) {
  const entry = (manifest.vehicles[v.id] ??= {
    back: `vehicles/${v.id}-back.svg`,
    front: `vehicles/${v.id}-front.svg`,
    seat: { x: 48, y: 70, width: 44 },
  });
  ensureFile(entry.back, vehicleBack(hashColor(v.id)));
  ensureFile(entry.front, vehicleFront(hashColor(v.id)));
}

manifest.ui.icon ??= { src: 'ui/icon.svg' };

const sortKeys = (obj) => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  species: sortKeys(manifest.species),
  items: sortKeys(manifest.items),
  rooms: sortKeys(manifest.rooms),
  vehicles: sortKeys(manifest.vehicles),
  games: sortKeys(manifest.games),
  ui: sortKeys(manifest.ui),
};
mkdirSync(path.dirname(manifestPath), { recursive: true });
writeFileSync(manifestPath, JSON.stringify(out, null, 2) + '\n');

console.log(created.length ? `Created ${created.length} placeholder file(s):\n  ${created.join('\n  ')}` : 'All art present.');
console.log('Manifest up to date: client/public/assets/sprites/manifest.json');
