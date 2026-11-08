// One room theme in the shop (Princess, Jungle...): buy the whole set at a discount, or any
// piece on its own. The price shown here is only a preview; the server works out the real one.
import { useState } from 'react';
import { quotePack, type Item, type ThemePack } from '@kk/shared';
import { useBuyPack, useCatalogLookup, useMe, useOwnedCounts } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { Modal } from './Modal.tsx';
import { ShopShelf } from './ShopShelf.tsx';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox } from './ui.tsx';

export function ThemeShelf({ pack }: { pack: ThemePack }) {
  const catalog = useCatalogLookup();
  const { data: me } = useMe();
  const owned = useOwnedCounts();
  const [confirming, setConfirming] = useState(false);
  if (!catalog || !me) return null;

  const pieces = pack.itemIds.map((id) => catalog.item(id)).filter((i): i is Item => !!i);
  const quote = quotePack(pack, (id) => catalog.item(id)?.price ?? 0, (id) => (owned.get(id) ?? 0) > 0);
  const missingAll = quote.missing.length === pieces.length;
  const affordable = quote.price <= me.coins;

  return (
    <>
      <div className="theme-set">
        <p className="theme-set__blurb">{pack.description}</p>
        {quote.missing.length === 0 ? (
          <p className="theme-set__done">You have the whole set! Decorate a room with it at home.</p>
        ) : (
          <div className="theme-set__deal">
            <div>
              <strong>{missingAll ? `All ${pieces.length} pieces` : `The ${quote.missing.length} pieces you don't have yet`}</strong>
              <span className="theme-set__prices">
                <s>
                  <Coins amount={quote.fullPrice} size={16} />
                </s>
                <span className="theme-set__save">{pack.discountPercent}% off</span>
              </span>
            </div>
            <button
              className={`btn ${affordable ? 'btn--sun' : 'btn--plain'}`}
              onClick={() => setConfirming(true)}
              disabled={!affordable}
              title={affordable ? 'Buy the set' : `Not enough ${catalog.game.currency.plural}`}
            >
              Buy the set <Coins amount={quote.price} size={18} />
            </button>
          </div>
        )}
      </div>
      <h3 className="theme-set__heading">Or buy pieces one at a time</h3>
      <ShopShelf items={pieces} />
      {confirming && <BuySetModal pack={pack} missing={quote.missing} price={quote.price} coins={me.coins} onClose={() => setConfirming(false)} />}
    </>
  );
}

function BuySetModal(props: { pack: ThemePack; missing: string[]; price: number; coins: number; onClose: () => void }) {
  const { pack, missing, price, coins, onClose } = props;
  const buy = useBuyPack();
  const toast = useToast();
  const skipped = pack.itemIds.length - missing.length;

  const confirm = () =>
    buy.mutate(pack.id, {
      onSuccess: (res) => {
        toast(`You got the ${pack.name} set! (${res.items.length} new pieces)`);
        onClose();
      },
    });

  return (
    <Modal
      title={`Buy the ${pack.name} set`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--sun" onClick={confirm} disabled={buy.isPending || price > coins}>
            {buy.isPending ? 'Buying...' : 'Buy for'} <Coins amount={price} size={18} />
          </button>
        </>
      }
    >
      <div className="buy">
        <div className="theme-set__icons">
          {missing.map((id) => (
            <ItemIcon key={id} itemId={id} size={64} />
          ))}
        </div>
        {skipped > 0 && <p className="muted">You already have {skipped === 1 ? '1 piece' : `${skipped} pieces`}, so you don't pay for {skipped === 1 ? 'it' : 'them'}.</p>}
        <p className="buy__balance">
          You have <Coins amount={coins} size={18} />
        </p>
        {buy.error && <ErrorBox error={buy.error} />}
      </div>
    </Modal>
  );
}
