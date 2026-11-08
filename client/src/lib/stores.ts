import type { ItemCategory } from '@kk/shared';

export interface Store {
  id: string;
  name: string;
  blurb: string;
  /** Key in the sprite manifest's `ui` section. */
  art: string;
  categories: ItemCategory[];
}

/** How the shop's categories are split across the storefronts on the town street. */
export const STORES: Store[] = [
  {
    id: 'treats',
    name: 'Treat Trail',
    blurb: 'Snacks and toys for your pets.',
    art: 'store-treats',
    categories: ['food', 'toy'],
  },
  {
    id: 'furniture',
    name: 'Nook & Nettle',
    blurb: 'Furniture, wallpaper and floors.',
    art: 'store-furniture',
    categories: ['furniture', 'decor'],
  },
  {
    id: 'clothes',
    name: 'Thread & Thimble',
    blurb: 'Hats, sweaters and shoes for every outing.',
    art: 'store-clothes',
    categories: ['clothing'],
  },
];

export const storeById = (id: string | null) => STORES.find((s) => s.id === id);
