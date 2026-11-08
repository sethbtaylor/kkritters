// The post office gift table: wrap up coins and/or an item for a friend, and open presents that
// came for you. The server moves everything; this only shows what it says back.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { GiftDTO } from '@kk/shared';
import { useCatalogLookup, useFriends, useGifts, useInventory, useMe, useOpenGift, useSendGift } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { GiftIcon } from './Icons.tsx';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox, Loading } from './ui.tsx';

type Box = GiftDTO['direction'];

export function GiftDesk({ initialTo = null }: { initialTo?: string | null }) {
  const gifts = useGifts();
  const friends = useFriends();
  const [box, setBox] = useState<Box>('received');

  if (gifts.isLoading || friends.isLoading) return <Loading />;
  if (gifts.error || !gifts.data) return <ErrorBox error={gifts.error} />;
  const { unopened } = gifts.data;
  const shown = gifts.data.gifts.filter((g) => g.direction === box);

  return (
    <>
      <p className="muted">Wrap up a present for a friend. They get a surprise to open next time they visit!</p>
      <div className="mail-layout">
        <SendGiftForm key={initialTo ?? ''} initialTo={initialTo} />
        <section className="card mail-list">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={box === 'received'} className={`tab ${box === 'received' ? 'is-active' : ''}`} onClick={() => setBox('received')}>
              For you{unopened > 0 && ` (${unopened})`}
            </button>
            <button role="tab" aria-selected={box === 'sent'} className={`tab ${box === 'sent' ? 'is-active' : ''}`} onClick={() => setBox('sent')}>
              Sent
            </button>
          </div>
          {shown.length ? (
            <ul className="gift-list">
              {shown.map((g) => (
                <GiftRow key={g.id} gift={g} />
              ))}
            </ul>
          ) : (
            <p className="muted">{box === 'received' ? 'No gifts yet.' : "You haven't sent any gifts yet."}</p>
          )}
        </section>
      </div>
    </>
  );
}

function SendGiftForm({ initialTo }: { initialTo: string | null }) {
  const { data: me } = useMe();
  const friends = useFriends().data?.friends ?? [];
  const limits = useGifts().data;
  const { data: inventory } = useInventory();
  const catalog = useCatalogLookup();
  const send = useSendGift();
  const toast = useToast();
  const [to, setTo] = useState(initialTo && friends.some((f) => f.id === initialTo) ? initialTo : '');
  const [coins, setCoins] = useState(0);
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');

  if (!limits || !catalog) return <Loading />;
  if (friends.length === 0) {
    return (
      <div className="card mail-compose">
        <h2>Send a gift</h2>
        <p className="muted">Gifts can only go to friends. Make a friend at the park first!</p>
        <Link className="btn btn--sun" to="/town/park">
          Go to the park
        </Link>
      </div>
    );
  }

  const plural = catalog.game.currency.plural;
  const spare = (inventory ?? [])
    .map((e) => ({ itemId: e.itemId, spare: e.quantity - e.inUse, item: catalog.item(e.itemId) }))
    .filter((e) => e.spare > 0 && e.item);
  const picked = spare.find((e) => e.itemId === itemId);
  const maxQty = Math.min(picked?.spare ?? 0, limits.maxQuantity);
  const maxCoins = Math.min(me?.coins ?? 0, limits.maxCoins);
  const empty = coins <= 0 && !picked;
  const friendName = friends.find((f) => f.id === to)?.displayName ?? 'your friend';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send.mutate(
      { to, coins, itemId: picked ? itemId : null, quantity: picked ? Math.min(quantity, maxQty) : 0, note },
      {
        onSuccess: () => {
          toast(`Gift sent to ${friendName}!`);
          setCoins(0);
          setItemId('');
          setQuantity(1);
          setNote('');
        },
      },
    );
  };

  return (
    <form className="card mail-compose" onSubmit={submit}>
      <h2>Send a gift</h2>
      <label>
        To
        <select value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="" disabled>
            Pick a friend
          </option>
          {friends.map((f) => (
            <option key={f.id} value={f.id}>
              {f.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        {plural[0]!.toUpperCase() + plural.slice(1)} (up to {maxCoins})
        <input type="number" min={0} max={maxCoins} step={1} value={coins} onChange={(e) => setCoins(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
      </label>
      <label>
        An item from your bag
        <select value={itemId} onChange={(e) => { setItemId(e.target.value); setQuantity(1); }}>
          <option value="">No item</option>
          {spare.map((e) => (
            <option key={e.itemId} value={e.itemId}>
              {e.item!.name} ({e.spare} spare)
            </option>
          ))}
        </select>
      </label>
      {picked && (
        <div className="gift-pick">
          <ItemIcon itemId={picked.itemId} size={52} />
          {maxQty > 1 ? (
            <label>
              How many?
              <input type="number" min={1} max={maxQty} step={1} value={quantity} onChange={(e) => setQuantity(Math.min(maxQty, Math.max(1, Math.floor(Number(e.target.value) || 1))))} />
            </label>
          ) : (
            <span>1 {picked.item!.name}</span>
          )}
        </div>
      )}
      <label>
        Note (optional)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={3} />
      </label>
      {send.error && <ErrorBox error={send.error} />}
      <p className="muted">
        {limits.sendsLeftToday > 0
          ? `You can send ${limits.sendsLeftToday} more ${limits.sendsLeftToday === 1 ? 'gift' : 'gifts'} today.`
          : "You've sent all your gifts for today. Try again tomorrow!"}
      </p>
      <button className="btn btn--berry" disabled={send.isPending || !to || empty || limits.sendsLeftToday === 0}>
        <GiftIcon size={20} /> {send.isPending ? 'Wrapping...' : 'Wrap it up and send'}
      </button>
    </form>
  );
}

function GiftRow({ gift }: { gift: GiftDTO }) {
  const open = useOpenGift();
  const toast = useToast();
  const catalog = useCatalogLookup();
  const wrapped = gift.direction === 'received' && !gift.opened;
  const item = gift.itemId ? catalog?.item(gift.itemId) : undefined;

  const unwrap = () =>
    open.mutate(gift.id, {
      onSuccess: ({ gift: g }) => toast(`You opened ${g.from}'s gift!`),
      onError: (err) => toast((err as Error).message, 'error'),
    });

  return (
    <li className={`gift-row ${wrapped ? 'is-wrapped' : ''}`}>
      <span className="gift-row__icon">
        <GiftIcon size={40} />
      </span>
      <span className="gift-row__text">
        <strong>{gift.direction === 'received' ? `From ${gift.from}` : `To ${gift.to}`}</strong>
        {!wrapped && (
          <span className="gift-row__contents">
            {gift.coins > 0 && <Coins amount={gift.coins} size={18} />}
            {gift.itemId && (
              <span className="gift-row__item">
                <ItemIcon itemId={gift.itemId} size={28} />
                {item?.name ?? 'Item'}
                {gift.quantity > 1 && ` x${gift.quantity}`}
              </span>
            )}
          </span>
        )}
        {gift.note && <span className="gift-row__note">"{gift.note}"</span>}
        <small>
          {new Date(gift.createdAt).toLocaleString()}
          {gift.direction === 'sent' && (gift.opened ? ' · opened' : ' · still wrapped')}
        </small>
      </span>
      {wrapped && (
        <button className="btn btn--sun btn--small" disabled={open.isPending} onClick={unwrap}>
          {open.isPending ? 'Opening...' : 'Open it!'}
        </button>
      )}
    </li>
  );
}
