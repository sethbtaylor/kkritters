// The closet view: clothes on shelves, a rail and a shoe rack, with your pet at the mirror.
// Pets can only change clothes when a closet is placed in your home (the server checks too).
import { useState } from 'react';
import { Link } from 'react-router';
import { CLOTHING_SLOTS, type ClothingItem, type ClothingSlot, type PetDTO } from '@kk/shared';
import { useCatalogLookup, useInventory, usePlacedCloset, useWardrobe } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { Modal } from './Modal.tsx';
import { useToast } from './Toast.tsx';

const SECTIONS: Record<ClothingSlot, { title: string; kind: string }> = {
  hat: { title: 'Hats', kind: 'shelf' },
  shirt: { title: 'Tops', kind: 'rail' },
  shoes: { title: 'Shoes', kind: 'rack' },
};

interface Props {
  pets: PetDTO[];
  /** Which pet to dress first. Defaults to the first one. */
  petId?: string;
  /** The closet you clicked (its item id), for its colors. Defaults to the one in your home. */
  closetId?: string;
  onClose: () => void;
}

export function Closet({ pets, petId, closetId, onClose }: Props) {
  const placed = usePlacedCloset();
  const [chosenId, setChosenId] = useState(petId);
  const pet = pets.find((p) => p.id === chosenId) ?? pets[0];
  if (!pet || placed === undefined) return null;

  if (!closetId && !placed) {
    return (
      <Modal title="You need a closet" onClose={onClose}>
        <div className="empty">
          <p>Pets change clothes at a closet. Buy one at Nook &amp; Nettle and put it in your home, then click it to dress up!</p>
          <Link to="/town/furniture" className="btn btn--sun">
            Go to Nook &amp; Nettle
          </Link>
        </div>
      </Modal>
    );
  }

  const look = (closetId ?? placed ?? '').split('.')[1] ?? '';
  return <ClosetInside key={pet.id} pet={pet} pets={pets} onPickPet={setChosenId} look={look} onClose={onClose} />;
}

function ClosetInside({ pet, pets, onPickPet, look, onClose }: { pet: PetDTO; pets: PetDTO[]; onPickPet: (id: string) => void; look: string; onClose: () => void }) {
  const catalog = useCatalogLookup();
  const { data: inventory } = useInventory();
  const { wear, takeOff } = useWardrobe(pet.id);
  const toast = useToast();
  const [undressing, setUndressing] = useState(false);
  const busy = wear.isPending || takeOff.isPending || undressing;
  const onError = (err: Error) => toast(err.message, 'error');

  const clothes = (inventory ?? [])
    .map((e) => ({ entry: e, item: catalog?.item(e.itemId) }))
    .filter((c): c is { entry: typeof c.entry; item: ClothingItem } => c.item?.category === 'clothing');
  const worn = CLOTHING_SLOTS.filter((slot) => pet.outfit[slot]);

  const takeAllOff = async () => {
    setUndressing(true);
    try {
      for (const slot of worn) await takeOff.mutateAsync(slot);
    } catch (err) {
      onError(err as Error);
    } finally {
      setUndressing(false);
    }
  };

  const section = (slot: ClothingSlot) => {
    const { title, kind } = SECTIONS[slot];
    const options = clothes.filter((c) => c.item.slot === slot);
    return (
      <section key={slot} className={`closet__section closet__section--${kind}`}>
        <h3>{title}</h3>
        <div className="closet__row">
          {options.length === 0 && <span className="muted">Nothing here yet</span>}
          {options.map(({ entry, item }) => {
            const isOn = pet.outfit[slot] === item.id;
            // A spare copy is needed unless this pet already wears it.
            const spare = entry.quantity - entry.inUse;
            return (
              <button
                key={item.id}
                className={`closet__item ${isOn ? 'is-on' : ''}`}
                disabled={busy || (!isOn && spare <= 0)}
                title={isOn ? `Take off ${item.name}` : spare <= 0 ? 'Another pet is wearing this' : `Try on ${item.name}`}
                onClick={() => (isOn ? takeOff.mutate(slot, { onError }) : wear.mutate(item.id, { onError }))}
              >
                {kind === 'rail' && <span className="closet__hanger" aria-hidden />}
                <ItemIcon itemId={item.id} size={36} />
                <span>{item.name}</span>
                {(isOn || spare <= 0) && <small>{isOn ? 'Wearing' : 'In use'}</small>}
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <Modal
      title={`${pet.name}'s closet`}
      onClose={onClose}
      wide
      footer={
        <Link to="/town/clothes" className="btn btn--small btn--plain">
          Shop for clothes at Thread &amp; Thimble
        </Link>
      }
    >
      {/* Pet in the middle at the mirror, with a closet half on each side. */}
      <div className={`closet closet--${look}`}>
        <div className="closet__side">{(['hat', 'shoes'] as const).map(section)}</div>

        <div className="closet__mirror">
          <div className="closet__glass">
            <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} mood="happy" size={190} />
          </div>
          {pets.length > 1 && (
            <div className="closet__pets" aria-label="Who's dressing up?">
              {pets.map((p) => (
                <button key={p.id} className={`item-menu__pet ${p.id === pet.id ? 'is-selected' : ''}`} onClick={() => onPickPet(p.id)} title={p.name} disabled={busy}>
                  <PetAvatar speciesId={p.speciesId} colorId={p.colorId} outfit={p.outfit} pose="idle" size={34} />
                </button>
              ))}
            </div>
          )}
          <button className="btn btn--small btn--plain" disabled={busy || worn.length === 0} onClick={() => void takeAllOff()}>
            Take it all off
          </button>
          {clothes.length === 0 && <p className="closet__empty">The closet is empty! Thread &amp; Thimble on the town street sells hats, tops and shoes.</p>}
        </div>

        <div className="closet__side">{section('shirt')}</div>
      </div>
    </Modal>
  );
}
