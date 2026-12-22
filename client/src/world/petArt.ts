// Pictures for drawing on the world map's <canvas>: a pet wearing its outfit, and a ride with a
// pet sitting in it. Built from the same layers PetAvatar / RideAvatar use (and laid out the same
// way), drawn once into an offscreen canvas and cached by look.
import type { ClothingSlot } from '@kk/shared';
import type { CatalogLookup } from '../api/hooks.ts';
import { loadSvgText } from '../art/InlineSvg.tsx';
import { dressPetSvg } from '../art/garments.ts';
import { assetUrl, loadFit, WORN_ASPECT, type SpriteManifest } from '../art/manifest.ts';
import { loadImage } from '../art/petImage.ts';

export interface PetLook {
  speciesId: string;
  colorId: string;
  outfit?: Partial<Record<ClothingSlot, string>>;
  /** A sea pet out in the sea: drawn without its water ball. */
  swim?: boolean;
}

/** Pixel size of the cached pet pictures (drawn smaller on the map). */
const PET_PX = 192;
/** Cached ride pictures are this wide (3:2, like the art). */
const RIDE_PX = 300;
const LAYER_ORDER: ClothingSlot[] = ['shoes', 'shirt', 'hat'];

export const lookKey = (p: PetLook) =>
  `${p.speciesId}:${p.colorId}:${LAYER_ORDER.map((s) => p.outfit?.[s] ?? '').join(',')}${p.swim ? ':swim' : ''}`;

/** On land, a sea pet sits in a ball of water this big (of the picture), a bit below the middle. */
const BALL_FIT = 0.76;
const BALL_TOP = 0.1;

export function makeArtCache(manifest: SpriteManifest, catalog: CatalogLookup) {
  const pets = new Map<string, HTMLCanvasElement | null>();
  const rides = new Map<string, HTMLCanvasElement | null>();
  const pending = new Map<string, Promise<HTMLCanvasElement | null>>();
  const images = new Map<string, HTMLImageElement | null>();

  const image = (url: string) => {
    if (!images.has(url)) {
      images.set(url, null);
      void loadImage(url).then((im) => images.set(url, im));
    }
    return images.get(url) ?? null;
  };

  async function buildPet(look: PetLook) {
    const art = manifest.species[look.speciesId];
    if (!art) return null;
    const color = catalog.color(look.colorId) ?? catalog.colors[0]!;
    let url: string;
    const topDef = look.outfit?.shirt ? manifest.items[look.outfit.shirt]?.top : undefined;
    const fit = topDef ? (await loadFit())[look.speciesId] : undefined;
    const dressed = !!topDef && !!fit && art.colorMode === 'tint';
    if (art.colorMode === 'variants') url = assetUrl(art.variants?.[look.colorId] ?? art.src);
    else {
      const raw = await loadSvgText(assetUrl(art.src));
      if (!raw) return null;
      const text = dressed ? dressPetSvg(raw, fit, topDef) : raw;
      const colored = text.replace(/var\(--pet-main[^)]*\)/g, color.hex).replace(/var\(--pet-shade[^)]*\)/g, color.shade);
      url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colored)}`;
    }
    const body = await loadImage(url);
    if (!body) return null;
    const layers = await Promise.all(
      LAYER_ORDER.map(async (slot) => {
        const itemId = look.outfit?.[slot];
        if (slot === 'shirt' && dressed) return null; // already part of the picture
        const anchor = art.anchors?.[slot];
        const item = itemId ? manifest.items[itemId] : undefined;
        const src = item?.worn ?? item?.src;
        if (!anchor || !src) return null;
        const im = await loadImage(assetUrl(src));
        return im ? { slot, anchor, im } : null;
      }),
    );
    const c = document.createElement('canvas');
    c.width = c.height = PET_PX;
    const ctx = c.getContext('2d')!;
    const inBall = !!catalog.speciesById(look.speciesId)?.marine && !look.swim;
    if (inBall) {
      drawBallBack(ctx, PET_PX);
      ctx.save();
      ctx.translate(PET_PX * ((1 - BALL_FIT) / 2), PET_PX * BALL_TOP);
      ctx.scale(BALL_FIT, BALL_FIT);
    }
    ctx.drawImage(body, 0, 0, PET_PX, PET_PX);
    // Same placement as PetAvatar: centred on the anchor, % of the box, rotated, squashed to fit.
    for (const layer of layers) {
      if (!layer) continue;
      const { slot, anchor, im } = layer;
      const w = (anchor.width / 100) * PET_PX;
      const aspect = im.naturalWidth ? im.naturalHeight / im.naturalWidth : WORN_ASPECT[slot];
      const h = w * aspect;
      const squash = anchor.height ? anchor.height / (anchor.width * WORN_ASPECT[slot]) : 1;
      ctx.save();
      ctx.translate((anchor.x / 100) * PET_PX, (anchor.y / 100) * PET_PX);
      if (anchor.rotate) ctx.rotate((anchor.rotate * Math.PI) / 180);
      ctx.scale(1, squash);
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    if (inBall) {
      ctx.restore();
      drawBallFront(ctx, PET_PX);
    }
    return c;
  }

  async function buildRide(vehicleId: string, look: PetLook | null) {
    const art = manifest.vehicles[vehicleId];
    if (!art) return null;
    const [back, front, rotor, pet] = await Promise.all([
      loadImage(assetUrl(art.back)),
      loadImage(assetUrl(art.front)),
      art.rotor ? loadImage(assetUrl(art.rotor.src)) : Promise.resolve(null),
      look ? petCanvas(look) : Promise.resolve(null),
    ]);
    const W = RIDE_PX;
    const H = (RIDE_PX * 2) / 3;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    if (back) ctx.drawImage(back, 0, 0, W, H);
    if (pet) {
      const size = (art.seat.width / 100) * W;
      ctx.drawImage(pet, (art.seat.x / 100) * W - size / 2, (art.seat.y / 100) * H - size * 0.96, size, size);
    }
    if (front) ctx.drawImage(front, 0, 0, W, H);
    if (rotor) ctx.drawImage(rotor, 0, 0, W, H);
    return c;
  }

  function petCanvas(look: PetLook) {
    const key = lookKey(look);
    let p = pending.get(key);
    if (!p) {
      p = buildPet(look).catch(() => null);
      pending.set(key, p);
    }
    return p;
  }

  return {
    /** The pet in its outfit, or null while it's still being drawn. */
    pet(look: PetLook) {
      const key = lookKey(look);
      if (!pets.has(key)) {
        pets.set(key, null);
        void petCanvas(look).then((c) => pets.set(key, c));
      }
      return pets.get(key) ?? null;
    },
    /** A ride, with this pet sitting in it (or empty when parked). */
    ride(vehicleId: string, look: PetLook | null) {
      const key = `${vehicleId}|${look ? lookKey(look) : ''}`;
      if (!rides.has(key)) {
        rides.set(key, null);
        void buildRide(vehicleId, look)
          .catch(() => null)
          .then((c) => rides.set(key, c));
      }
      return rides.get(key) ?? null;
    },
    /** A sprite-manifest ui / item picture (house art, the pizza bike...). */
    ui(key: string) {
      const src = manifest.ui[key]?.src ?? manifest.items[key]?.src;
      return src ? image(assetUrl(src)) : null;
    },
  };
}

export type ArtCache = ReturnType<typeof makeArtCache>;

/** The water inside a sea pet's ball (drawn behind the pet). */
function drawBallBack(ctx: CanvasRenderingContext2D, px: number) {
  const r = px * 0.49;
  const g = ctx.createRadialGradient(px / 2, px * 0.38, r * 0.1, px / 2, px / 2, r);
  g.addColorStop(0, 'rgba(196,240,255,0.55)');
  g.addColorStop(0.7, 'rgba(86,186,232,0.6)');
  g.addColorStop(1, 'rgba(52,150,210,0.7)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(px / 2, px / 2, r, 0, Math.PI * 2);
  ctx.fill();
}

/** The ball's glass: a rim, a shine and a few bubbles (drawn over the pet). */
function drawBallFront(ctx: CanvasRenderingContext2D, px: number) {
  const r = px * 0.49;
  const cx = px / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(120,200,240,0.12)';
  ctx.fill();
  ctx.lineWidth = px * 0.03;
  ctx.strokeStyle = 'rgba(42,35,80,0.35)';
  ctx.stroke();
  ctx.lineWidth = px * 0.018;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(px * 0.31, px * 0.2, px * 0.12, px * 0.055, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  for (const [bx, by, br] of [[0.74, 0.3, 0.035], [0.8, 0.42, 0.022], [0.22, 0.7, 0.028]] as const) {
    ctx.beginPath();
    ctx.arc(px * bx, px * by, px * br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
