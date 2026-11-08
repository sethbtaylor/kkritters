// What's on one shop shelf: item cards with prices, and the buy dialog.
// Prices and balances always come from the server; this only shows them.
import { useState } from 'react';
import type { Item } from '@kk/shared';
import { useBuy, useCatalogLookup, useMe, useOwnedCounts } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { ItemFacts } from './ItemFacts.tsx';
import { Modal } from './Modal.tsx';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox } from './ui.tsx';

export function ShopShelf({ items }: { items: Item[] }) {
  const catalog = useCatalogLookup();
  const { data: me } = useMe();
  const owned = useOwnedCounts();
  const [buying, setBuying] = useState<Item | null>(null);
  if (!catalog || !me) return null;
  if (!items.length) return <p className="muted">This shelf is empty right now. Check back soon!</p>;

  return (
    <>
      <div className="item-grid">
        {items.map((item) => {
          const affordable = item.price <= me.coins;
          return (
            <article key={item.id} className="card shop-card">
              <div className="shop-card__icon">
                <ItemIcon itemId={item.id} size={84} />
              </div>
              <h3>{item.name}</h3>
              <p className="shop-card__desc">{item.description}</p>
              <ItemFacts item={item} />
              <div className="shop-card__foot">
                <span className="shop-card__owned">{owned.get(item.id) ? `Own ${owned.get(item.id)}` : ''}</span>
                <button
                  className={`btn btn--small ${affordable ? 'btn--sun' : 'btn--plain'}`}
                  onClick={() => setBuying(item)}
                  disabled={!affordable}
                  title={affordable ? 'Buy' : `Not enough ${catalog.game.currency.plural}`}
                >
                  <Coins amount={item.price} size={18} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {buying && <BuyModal item={buying} coins={me.coins} onClose={() => setBuying(null)} />}
    </>
  );
}

function BuyModal({ item, coins, onClose }: { item: Item; coins: number; onClose: () => void }) {
  const catalog = useCatalogLookup();
  const buy = useBuy();
  const toast = useToast();
  const [qty, setQty] = useState(1);
  const maxPerPurchase = catalog?.game.shop.maxQuantityPerPurchase ?? 1;
  const max = Math.max(1, Math.min(maxPerPurchase, item.price > 0 ? Math.floor(coins / item.price) : maxPerPurchase));
  const total = item.price * qty;

  const confirm = () =>
    buy.mutate(
      { itemId: item.id, quantity: qty },
      {
        onSuccess: () => {
          toast(qty > 1 ? `Bought ${qty} x ${item.name}!` : `Bought ${item.name}!`);
          onClose();
        },
      },
    );

  return (
    <Modal
      title={`Buy ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--sun" onClick={confirm} disabled={buy.isPending || total > coins}>
            {buy.isPending ? 'Buying...' : 'Buy for'} <Coins amount={total} size={18} />
          </button>
        </>
      }
    >
      <div className="buy">
        <ItemIcon itemId={item.id} size={96} />
        <div className="stepper">
          <button className="stepper__btn" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="Fewer">
            -
          </button>
          <span className="stepper__value" aria-live="polite">
            {qty}
          </span>
          <button className="stepper__btn" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max} aria-label="More">
            +
          </button>
        </div>
        <p className="buy__balance">
          You have <Coins amount={coins} size={18} />
        </p>
        {buy.error && <ErrorBox error={buy.error} />}
      </div>
    </Modal>
  );
}
