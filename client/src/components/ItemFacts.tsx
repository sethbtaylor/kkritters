import type { Item, ItemCategory } from '@kk/shared';
import { itemEffects } from '../lib/format.ts';
import { BallIcon, BowlIcon, LampIcon, ShirtIcon, WallpaperIcon } from './Icons.tsx';
import { EffectChips } from './ui.tsx';

export const CATEGORY_ICONS: Record<ItemCategory, typeof BowlIcon> = {
  food: BowlIcon,
  toy: BallIcon,
  furniture: LampIcon,
  decor: WallpaperIcon,
  clothing: ShirtIcon,
};

const PLACEMENT_LABELS = { floor: 'Floor', wall: 'Wall', rug: 'Rug' } as const;

/** One-line summary of what an item does: stat effects, size, where it goes, clothing slot. */
export function ItemFacts({ item }: { item: Item }) {
  if (item.category === 'clothing') return <span className="fact">Wear on: {item.slot}</span>;
  if (item.category === 'decor') return <span className="fact">{item.surface === 'wall' ? 'Wallpaper' : 'Flooring'}</span>;
  if (item.category === 'furniture') {
    return (
      <span className="facts">
        <span className="fact">
          {PLACEMENT_LABELS[item.placement]} {item.footprint.w}x{item.footprint.h}
        </span>
        {item.restEffects && <span className="fact fact--bed">Bed</span>}
        <EffectChips effects={item.restEffects} />
      </span>
    );
  }
  return <EffectChips effects={itemEffects(item)} />;
}
