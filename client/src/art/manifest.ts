// The sprite manifest (public/assets/sprites/manifest.json) maps game ids to art files.
// Swapping art = drop a file into public/assets and point the manifest entry at it.
import { useQuery } from '@tanstack/react-query';
import type { ClothingSlot } from '@kk/shared';
import type { PetFit, TopDef } from './garments.ts';

export const ASSET_BASE = '/assets/';

/** Where a clothing slot sits on a pet: center point and width, in % of the avatar box. */
export interface Anchor {
  x: number;
  y: number;
  width: number;
  /** Optional height, to squash the clothes to fit a short body. Omit to keep the art's own shape. */
  height?: number;
  rotate?: number;
}

/**
 * Height / width of the worn clothing art in each slot (every hat is drawn 100x60,
 * every top 100x56, every pair of shoes 100x34).
 */
export const WORN_ASPECT: Record<ClothingSlot, number> = { hat: 0.6, shirt: 0.56, shoes: 0.34 };

export interface SpeciesArt {
  src: string;
  /**
   * "tint": one SVG whose fills use var(--pet-main) / var(--pet-shade), recolored at runtime.
   * "variants": one file per color id (e.g. hand-painted PNGs); falls back to `src`.
   */
  colorMode: 'tint' | 'variants';
  variants?: Record<string, string>;
  anchors?: Partial<Record<ClothingSlot, Anchor>>;
}

export interface ItemArt {
  /** Icon (shop, inventory) and, for furniture, how it looks in a room. */
  src: string;
  /** Clothing: the image drawn on the pet (hats and shoes). */
  worn?: string;
  /** Tops: how the top is built on each pet's own body (see garments.ts). */
  top?: TopDef;
  /** Wallpaper/flooring: the repeating tile. */
  tile?: string;
  /**
   * Furniture that can be switched on/off in the house (lamp light, window curtains).
   * The art shows the "on" state through parts with classes like .kk-light or .kk-curtain-l.
   */
  toggle?: { on: string; off: string };
  /**
   * Beds and seats: where a pet's feet go when it naps or sits on this, as a fraction of the
   * footprint's depth from the back (0) to the front (1). Depends on where the art draws the seat.
   */
  perchY?: number;
}

/** A park ride, drawn in two layers with the pet sitting between them. */
export interface VehicleArt {
  back: string;
  front: string;
  /** Where the pet sits: feet position and pet width, in % of the vehicle picture. */
  seat: { x: number; y: number; width: number };
  /** A helicopter's rotor, drawn on top and spun around `x` (% across the picture) when it's on. */
  rotor?: { src: string; x: number };
}

export interface RoomArt {
  wall: string;
  floor: string;
  /** tile = repeats per cell; full = one wall-height strip per cell; scene = one wide outdoor picture across the whole wall. */
  wallFit?: 'tile' | 'full' | 'scene';
}

export interface SpriteManifest {
  species: Record<string, SpeciesArt>;
  items: Record<string, ItemArt>;
  rooms: Record<string, RoomArt>;
  vehicles: Record<string, VehicleArt>;
  games: {
    match3?: { tiles: string[] };
    runner?: { obstacles: string[]; coin: string };
    soccer?: { ball: string };
  };
  ui: Record<string, ItemArt>;
}

export const assetUrl = (src: string) => ASSET_BASE + src;

let fitPromise: Promise<Record<string, PetFit>> | null = null;
/** Each pet's body measurements (made by scripts/build-fit.mjs), for building clothes to fit. */
export function loadFit() {
  fitPromise ??= fetch(assetUrl('sprites/fit.json')).then((r) => (r.ok ? r.json() : {}), () => ({}));
  return fitPromise;
}

export function useFit() {
  return useQuery({ queryKey: ['pet-fit'], queryFn: loadFit, staleTime: Infinity });
}

export function useManifest() {
  return useQuery({
    queryKey: ['manifest'],
    queryFn: async (): Promise<SpriteManifest> => {
      const res = await fetch(assetUrl('sprites/manifest.json'));
      if (!res.ok) throw new Error('Could not load sprite manifest');
      return res.json();
    },
    staleTime: Infinity,
  });
}
