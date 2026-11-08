// The post office trading table: swap coins and spare items with a friend. Each player builds
// their own side; any change clears both "yes"es, and the swap only happens when both say yes
// to the same version. The server does all the moving; this only shows what it says back.
import { useState } from 'react';
import { Link } from 'react-router';
import type { TradeDTO, TradeOfferRequest, TradesDTO, TradeSideDTO } from '@kk/shared';
import { ApiError } from '../api/client.ts';
import {
  useCancelTrade,
  useCatalogLookup,
  useConfirmTrade,
  useFriends,
  useInventory,
  useMe,
  useSetTradeOffer,
  useStartTrade,
  useTrades,
} from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { CloseIcon, TradeIcon } from './Icons.tsx';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox, Loading } from './ui.tsx';

type Offer = { coins: number; items: { itemId: string; quantity: number }[] };

const statusText = (t: TradeDTO) =>
  t.status === 'done'
    ? 'Trade done!'
    : t.status === 'cancelled'
      ? 'Called off'
      : t.me.confirmed
        ? `Waiting for ${t.them.displayName}`
        : t.waitingOnYou
          ? 'Your turn to look'
          : 'Still deciding';

export function TradeDesk({ initialWith = null }: { initialWith?: string | null }) {
  const trades = useTrades(true);
  const friends = useFriends();
  const [picked, setPicked] = useState<string | null>(null);

  if (trades.isLoading || friends.isLoading) return <Loading />;
  if (trades.error || !trades.data) return <ErrorBox error={trades.error} />;
  const data = trades.data;
  const all = [...data.open, ...data.recent];
  // Coming from the friend board picks the open trade with that friend, if there is one.
  const selectedId = picked ?? data.open.find((t) => t.them.userId === initialWith)?.id ?? null;
  const selected = all.find((t) => t.id === selectedId);

  return (
    <>
      <p className="muted">Swap coins and spare items with a friend. Nothing moves until you both say yes to the same trade.</p>
      <div className="mail-layout">
        <section className="card trade-list">
          <StartTrade data={data} initialWith={initialWith} onStarted={setPicked} />
          <h3>Open trades</h3>
          {data.open.length ? <TradeRows trades={data.open} selectedId={selectedId} onPick={setPicked} /> : <p className="muted">No open trades.</p>}
          {data.recent.length > 0 && (
            <>
              <h3>Recent</h3>
              <TradeRows trades={data.recent.slice(0, 6)} selectedId={selectedId} onPick={setPicked} />
            </>
          )}
        </section>
        <section className="card trade-view">
          {selected ? (
            <TradeView key={selected.id} trade={selected} limits={data} />
          ) : (
            <p className="muted">Pick a trade on the left, or start a new one with a friend.</p>
          )}
        </section>
      </div>
    </>
  );
}

function StartTrade({ data, initialWith, onStarted }: { data: TradesDTO; initialWith: string | null; onStarted: (id: string) => void }) {
  const friends = useFriends().data?.friends ?? [];
  const start = useStartTrade();
  const busy = new Set(data.open.map((t) => t.them.userId));
  const free = friends.filter((f) => !busy.has(f.id));
  const [withId, setWithId] = useState(initialWith && free.some((f) => f.id === initialWith) ? initialWith : '');

  if (friends.length === 0) {
    return (
      <div className="trade-start">
        <p className="muted">You can only trade with friends. Make a friend at the park first!</p>
        <Link className="btn btn--sun btn--small" to="/town/park">
          Go to the park
        </Link>
      </div>
    );
  }
  if (free.length === 0) return null;

  return (
    <form
      className="trade-start"
      onSubmit={(e) => {
        e.preventDefault();
        start.mutate(withId, { onSuccess: (t) => { onStarted(t.id); setWithId(''); } });
      }}
    >
      <label>
        Start a trade with
        <select value={withId} onChange={(e) => setWithId(e.target.value)} required>
          <option value="" disabled>
            Pick a friend
          </option>
          {free.map((f) => (
            <option key={f.id} value={f.id}>
              {f.displayName}
            </option>
          ))}
        </select>
      </label>
      <button className="btn btn--berry btn--small" disabled={!withId || start.isPending}>
        <TradeIcon size={16} /> Start
      </button>
      {start.error && <ErrorBox error={start.error} />}
    </form>
  );
}

function TradeRows({ trades, selectedId, onPick }: { trades: TradeDTO[]; selectedId: string | null; onPick: (id: string) => void }) {
  return (
    <ul className="trade-rows">
      {trades.map((t) => (
        <li key={t.id}>
          <button className={`trade-row ${t.id === selectedId ? 'is-active' : ''} ${t.waitingOnYou ? 'is-waiting' : ''}`} onClick={() => onPick(t.id)}>
            <strong>{t.them.displayName}</strong>
            <small>{statusText(t)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

const sameOffer = (a: Offer, b: Offer) =>
  a.coins === b.coins &&
  a.items.length === b.items.length &&
  a.items.every((i) => b.items.some((j) => j.itemId === i.itemId && j.quantity === i.quantity));

function TradeView({ trade, limits }: { trade: TradeDTO; limits: TradesDTO }) {
  const confirm = useConfirmTrade();
  const cancel = useCancelTrade();
  const toast = useToast();
  // Your unsaved changes, or null while showing what the server has.
  const [draft, setDraft] = useState<Offer | null>(null);
  const open = trade.status === 'open';
  const dirty = draft !== null && !sameOffer(draft, trade.me);
  const empty = trade.me.coins === 0 && trade.them.coins === 0 && !trade.me.items.length && !trade.them.items.length;

  const sayYes = () =>
    confirm.mutate(
      { id: trade.id, version: trade.version },
      {
        onSuccess: ({ trade: t }) => toast(t.status === 'done' ? `Trade with ${t.them.displayName} done!` : `You said yes. Waiting for ${t.them.displayName}.`),
        onError: (err) => toast((err as Error).message, 'error'),
      },
    );
  const callOff = () =>
    cancel.mutate(trade.id, {
      onSuccess: () => toast('Trade called off.'),
      onError: (err) => toast((err as Error).message, 'error'),
    });

  return (
    <div className="trade">
      <h2>
        <TradeIcon size={24} /> Trading with {trade.them.displayName}
      </h2>
      <p className={`trade__status ${trade.waitingOnYou ? 'is-waiting' : ''}`}>{statusLine(trade)}</p>
      <div className="trade__sides">
        <div className={`trade-side ${trade.me.confirmed ? 'is-yes' : ''}`}>
          <h3>You give {trade.me.confirmed && <span className="trade-yes">Said yes</span>}</h3>
          {open ? (
            <OfferEditor trade={trade} limits={limits} draft={draft} setDraft={setDraft} dirty={dirty} />
          ) : (
            <OfferList side={trade.me} />
          )}
        </div>
        <div className={`trade-side ${trade.them.confirmed ? 'is-yes' : ''}`}>
          <h3>
            {trade.them.displayName} gives {trade.them.confirmed && <span className="trade-yes">Said yes</span>}
          </h3>
          <OfferList side={trade.them} />
        </div>
      </div>
      {open && (
        <div className="trade__actions">
          <button
            className="btn btn--mint"
            disabled={dirty || empty || trade.me.confirmed || confirm.isPending}
            title={dirty ? 'Save your offer first' : undefined}
            onClick={sayYes}
          >
            {trade.me.confirmed ? 'You said yes' : trade.them.confirmed ? 'Say yes and trade!' : 'Say yes'}
          </button>
          <button className="btn btn--plain" disabled={cancel.isPending} onClick={callOff}>
            Call it off
          </button>
        </div>
      )}
    </div>
  );
}

function statusLine(t: TradeDTO) {
  const name = t.them.displayName;
  if (t.status === 'done') return `You and ${name} swapped. Check your bag!`;
  if (t.status === 'cancelled') return 'This trade was called off. Nothing moved.';
  if (t.me.confirmed) return `You said yes. Waiting for ${name} to say yes too.`;
  if (t.them.confirmed) return `${name} said yes! Look it over, then say yes to trade.`;
  return 'Put in what you want to give. When you both like the trade, both say yes. Any change means you both have to say yes again.';
}

function OfferList({ side }: { side: TradeSideDTO }) {
  const catalog = useCatalogLookup();
  if (side.coins === 0 && side.items.length === 0) return <p className="muted">Nothing yet.</p>;
  return (
    <ul className="trade-items">
      {side.coins > 0 && (
        <li>
          <Coins amount={side.coins} size={20} />
        </li>
      )}
      {side.items.map((i) => (
        <li key={i.itemId}>
          <ItemIcon itemId={i.itemId} size={36} />
          <span>{catalog?.item(i.itemId)?.name ?? 'Item'}</span>
          {i.quantity > 1 && <strong>x{i.quantity}</strong>}
        </li>
      ))}
    </ul>
  );
}

function OfferEditor({
  trade,
  limits,
  draft,
  setDraft,
  dirty,
}: {
  trade: TradeDTO;
  limits: TradesDTO;
  draft: Offer | null;
  setDraft: (d: Offer | null) => void;
  dirty: boolean;
}) {
  const { data: me } = useMe();
  const { data: inventory } = useInventory();
  const catalog = useCatalogLookup();
  const save = useSetTradeOffer();
  const toast = useToast();
  const offer: Offer = draft ?? { coins: trade.me.coins, items: trade.me.items };
  const edit = (next: Offer) => setDraft(next);

  if (!catalog) return <Loading />;
  const plural = catalog.game.currency.plural;
  const spareOf = (itemId: string) => {
    const e = inventory?.find((x) => x.itemId === itemId);
    return e ? e.quantity - e.inUse : 0;
  };
  const addable = (inventory ?? [])
    .filter((e) => e.quantity - e.inUse > 0 && catalog.item(e.itemId) && !offer.items.some((i) => i.itemId === e.itemId));
  const maxCoins = Math.min(me?.coins ?? 0, limits.maxCoins);
  const roomForMore = offer.items.length < limits.maxItemKinds;

  const submit = () =>
    save.mutate(
      { id: trade.id, offer: offer satisfies TradeOfferRequest },
      {
        onSuccess: () => setDraft(null),
        onError: (err) => {
          if (err instanceof ApiError && err.code === 'trade_closed') setDraft(null);
          toast((err as Error).message, 'error');
        },
      },
    );

  return (
    <div className="trade-editor">
      <label>
        {plural[0]!.toUpperCase() + plural.slice(1)} (up to {maxCoins})
        <input
          type="number"
          min={0}
          max={maxCoins}
          step={1}
          value={offer.coins}
          onChange={(e) => edit({ ...offer, coins: Math.min(maxCoins, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
        />
      </label>
      {offer.items.length > 0 && (
        <ul className="trade-items">
          {offer.items.map((line) => {
            const max = Math.min(Math.max(spareOf(line.itemId), line.quantity), limits.maxQuantity);
            const setQty = (q: number) =>
              edit({ ...offer, items: offer.items.map((i) => (i.itemId === line.itemId ? { ...i, quantity: q } : i)) });
            return (
              <li key={line.itemId}>
                <ItemIcon itemId={line.itemId} size={36} />
                <span>{catalog.item(line.itemId)?.name ?? 'Item'}</span>
                {max > 1 ? (
                  <input
                    className="trade-qty"
                    type="number"
                    min={1}
                    max={max}
                    value={line.quantity}
                    aria-label="How many"
                    onChange={(e) => setQty(Math.min(max, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                  />
                ) : (
                  <strong>x1</strong>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Take it out"
                  onClick={() => edit({ ...offer, items: offer.items.filter((i) => i.itemId !== line.itemId) })}
                >
                  <CloseIcon size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {roomForMore ? (
        <label>
          Add an item from your bag
          <select
            value=""
            onChange={(e) => e.target.value && edit({ ...offer, items: [...offer.items, { itemId: e.target.value, quantity: 1 }] })}
          >
            <option value="">{addable.length ? 'Pick an item' : 'No spare items'}</option>
            {addable.map((e) => (
              <option key={e.itemId} value={e.itemId}>
                {catalog.item(e.itemId)!.name} ({e.quantity - e.inUse} spare)
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="muted">That's as many different items as one trade can hold.</p>
      )}
      {dirty && (
        <div className="trade-editor__save">
          <button type="button" className="btn btn--sun btn--small" disabled={save.isPending} onClick={submit}>
            {save.isPending ? 'Saving...' : 'Save my offer'}
          </button>
          <button type="button" className="btn btn--plain btn--small" onClick={() => setDraft(null)}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
