// The bag's contents: used both by the full Bag page and the in-game Bag window.
import { useState } from 'react';
import { Link } from 'react-router';
import { ITEM_CATEGORIES, type Item, type PetDTO } from '@kk/shared';
import { useCareFor, useCatalogLookup, useHomePets, useInventory, type CareAction } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { useToast } from './Toast.tsx';
import { CATEGORY_ICONS, ItemFacts } from './ItemFacts.tsx';
import { ErrorBox, Loading } from './ui.tsx';
import { CATEGORY_LABELS } from '../lib/format.ts';

const IN_USE_LABEL: Record<string, string> = {
  furniture: 'In your house',
  decor: 'On your walls/floors',
  clothing: 'Being worn',
};

const USE: Record<CareAction & ('feed' | 'play'), { label: string; verb: string }> = {
  feed: { label: 'Feed', verb: 'ate' },
  play: { label: 'Play', verb: 'played with' },
};

/** The button on each Bag tile: feed food, play with toys, or a shortcut home for everything else. */
function ItemUse({ item, spare, onNavigate }: { item: Item; spare: number; onNavigate?: () => void }) {
  const { pets } = useHomePets();
  const care = useCareFor();
  const toast = useToast();
  const [choosing, setChoosing] = useState(false);

  const seed = item.category === 'food' && !!item.growMinutes;
  const action = item.category === 'food' && !seed ? 'feed' : item.category === 'toy' ? 'play' : null;

  if (!action) {
    const link = seed
      ? 'Plant in garden'
      : item.category === 'clothing'
        ? 'Dress up'
        : item.category === 'furniture' || item.category === 'decor'
          ? 'Decorate'
          : null;
    if (!link) return null;
    return (
      <Link to="/house" className="btn btn--small btn--plain inv-tile__use" onClick={onNavigate}>
        {link}
      </Link>
    );
  }

  const use = (pet: PetDTO) =>
    care.mutate(
      { petId: pet.id, action, itemId: item.id },
      {
        onSuccess: (updated) => {
          setChoosing(false);
          toast(`${updated.name} ${USE[action].verb} ${item.name}!`);
        },
        onError: (err) => toast(err.message, 'error'),
      },
    );

  if (!pets?.length) {
    return <span className="inv-tile__inuse">No pets at home</span>;
  }
  if (spare <= 0) return null;

  if (!choosing) {
    return (
      <button
        className={`btn btn--small ${action === 'feed' ? 'btn--tangerine' : 'btn--berry'} inv-tile__use`}
        disabled={care.isPending}
        onClick={() => (pets.length === 1 ? use(pets[0]!) : setChoosing(true))}
      >
        {USE[action].label}
      </button>
    );
  }

  return (
    <div className="inv-tile__pets">
      {pets.map((pet) => (
        <button
          key={pet.id}
          className="inv-tile__pet"
          title={pet.name}
          disabled={care.isPending}
          onClick={() => use(pet)}
        >
          <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} mood={pet.mood} size={40} />
          <span>{pet.name}</span>
        </button>
      ))}
      <button className="btn btn--small btn--plain" onClick={() => setChoosing(false)}>
        Cancel
      </button>
    </div>
  );
}

export function BagContents({ onNavigate }: { onNavigate?: () => void }) {
  const catalog = useCatalogLookup();
  const inventory = useInventory();

  if (!catalog || inventory.isLoading) return <Loading />;
  if (inventory.error) return <ErrorBox error={inventory.error} />;

  const entries = (inventory.data ?? [])
    .map((entry) => ({ ...entry, item: catalog.item(entry.itemId) }))
    .filter((e) => e.item);

  if (entries.length === 0) {
    return (
      <div className="card empty empty--big">
        <p>Your bag is empty. Time for a shopping trip!</p>
        <Link to="/world" className="btn btn--sun" onClick={onNavigate}>
          Head into town
        </Link>
      </div>
    );
  }

  return (
    <>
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
                  <ItemUse item={item!} spare={quantity - inUse} onNavigate={onNavigate} />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
