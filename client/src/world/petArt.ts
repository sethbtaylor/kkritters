// Pictures for drawing on the world map's <canvas>: a pet wearing its outfit, and a ride with a
// pet sitting in it. Built from the same layers PetAvatar / RideAvatar use (and laid out the same
// way), drawn once into an offscreen canvas and cached by look.
import type { ClothingSlot } from '@kk/shared';
import type { CatalogLookup } from '../api/hooks.ts';
import { loadSvgText } from '../art/InlineSvg.tsx';
import { assetUrl, WORN_ASPECT, type SpriteManifest } from '../art/manifest.ts';
import { loadImage } from '../art/petImage.ts';

export interface PetLook {
  speciesId: string;
  colorId: string;
  outfit?: Partial<Record<ClothingSlot, string>>;
}

/** Pixel size of the cached pet pictures (drawn smaller on the map). */
const PET_PX = 192;
/** Cached ride pictures are this wide (3:2, like the art). */
const RIDE_PX = 300;
const LAYER_ORDER: ClothingSlot[] = ['shoes', 'shirt', 'hat'];

export const lookKey = (p: PetLook) =>
  `${p.speciesId}:${p.colorId}:${LAYER_ORDER.map((s) => p.outfit?.[s] ?? '').join(',')}`;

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
    if (art.colorMode === 'variants') url = assetUrl(art.variants?.[look.colorId] ?? art.src);
    else {
      const text = await loadSvgText(assetUrl(art.src));
      if (!text) return null;
      const colored = text.replace(/var\(--pet-main[^)]*\)/g, color.hex).replace(/var\(--pet-shade[^)]*\)/g, color.shade);
      url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colored)}`;
    }
    const body = await loadImage(url);
    if (!body) return null;
    const layers = await Promise.all(
      LAYER_ORDER.map(async (slot) => {
        const itemId = look.outfit?.[slot];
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
