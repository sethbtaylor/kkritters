import { Link } from 'react-router';
import type { Item } from '@kk/shared';
import { useCatalogLookup, useInventory } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { itemEffects } from '../lib/format.ts';
import { Modal } from './Modal.tsx';
import { EffectChips, Loading } from './ui.tsx';

interface Props {
  title: string;
  /** Which owned items qualify, e.g. food for feeding. */
  filter: (item: Item) => boolean;
  emptyMessage: string;
  /** Non-consumables (toys, beds) show "reusable" instead of a count. */
  consumable: boolean;
  busy: boolean;
  onPick: (item: Item) => void;
  onClose: () => void;
}

export function ItemPicker({ title, filter, emptyMessage, consumable, busy, onPick, onClose }: Props) {
  const catalog = useCatalogLookup();
  const { data: inventory, isLoading } = useInventory();

  const choices = (inventory ?? [])
    .map((entry) => ({ entry, item: catalog?.item(entry.itemId) }))
    .filter((c): c is { entry: typeof c.entry; item: Item } => !!c.item && filter(c.item));

  return (
    <Modal title={title} onClose={onClose}>
      {isLoading || !catalog ? (
        <Loading />
      ) : choices.length === 0 ? (
        <div className="empty">
          <p>{emptyMessage}</p>
          <Link to="/world" className="btn btn--sun">
            Go shopping in town
          </Link>
        </div>
      ) : (
        <ul className="picker">
          {choices.map(({ entry, item }) => (
            <li key={item.id}>
              <button className="picker__item" disabled={busy} onClick={() => onPick(item)}>
                <ItemIcon itemId={item.id} size={52} />
                <span className="picker__text">
                  <strong>{item.name}</strong>
                  <EffectChips effects={itemEffects(item)} />
                </span>
                <span className="picker__qty">{consumable ? `x${entry.quantity}` : 'reusable'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
