import { Link } from 'react-router';
import { ITEM_CATEGORIES } from '@kk/shared';
import { useCatalogLookup, useInventory } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { CATEGORY_ICONS, ItemFacts } from '../components/ItemFacts.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { CATEGORY_LABELS } from '../lib/format.ts';

const IN_USE_LABEL: Record<string, string> = {
  furniture: 'In your house',
  decor: 'On your walls/floors',
  clothing: 'Being worn',
};

export function InventoryPage() {
  const catalog = useCatalogLookup();
  const inventory = useInventory();

  if (!catalog || inventory.isLoading) return <Loading />;
  if (inventory.error) return <ErrorBox error={inventory.error} />;

  const entries = (inventory.data ?? [])
    .map((entry) => ({ ...entry, item: catalog.item(entry.itemId) }))
    .filter((e) => e.item);
  const total = entries.reduce((sum, e) => sum + e.quantity, 0);

  return (
    <>
      <section className="page-head">
        <h1>Your bag</h1>
        <p>{total ? `${total} thing${total === 1 ? '' : 's'} tucked away.` : 'Nothing in here yet.'}</p>
      </section>

      {entries.length === 0 && (
        <div className="card empty empty--big">
          <p>Your bag is empty. Time for a shopping trip!</p>
          <Link to="/town" className="btn btn--sun">
            Head into town
          </Link>
        </div>
      )}

      {ITEM_CATEGORIES.map((cat) => {
        const group = entries.filter((e) => e.item!.category === cat);
        if (!group.length) return null;
        const Icon = CATEGORY_ICONS[cat];
        return (
          <section key={cat} className="inv-section">
            <h2 className="inv-section__title">
              <Icon size={26} /> {CATEGORY_LABELS[cat]}
            </h2>
            <div className="inv-grid">
              {group.map(({ itemId, quantity, inUse, item }) => (
                <div key={itemId} className="card inv-tile" title={item!.description}>
                  <span className="inv-tile__qty">x{quantity}</span>
                  <ItemIcon itemId={itemId} size={64} />
                  <strong>{item!.name}</strong>
                  <ItemFacts item={item!} />
                  {inUse > 0 && <span className="inv-tile__inuse">{IN_USE_LABEL[item!.category]}: {inUse}</span>}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
