import { useState } from 'react';
import { Link } from 'react-router';
import { STAT_KEYS, type Item, type PetDTO, type PlacementDTO } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BallIcon, BowlIcon, HatIcon, HeartIcon, MoonIcon } from '../components/Icons.tsx';
import { ItemPicker } from '../components/ItemPicker.tsx';
import { MoodLine } from '../components/MoodLine.tsx';
import { StatBar } from '../components/ui.tsx';
import { Closet } from '../components/Closet.tsx';
import { formatCountdown } from '../lib/format.ts';
import { Modal } from '../components/Modal.tsx';
import { useCountdown, useLiveStats } from '../lib/hooks.ts';
import { useHouseActions, type SendCommand } from './useHouseActions.ts';

type Picking = 'feed' | 'play' | 'rest' | null;

const PICKERS = {
  feed: { title: 'What should we eat?', empty: "You don't have any food.", consumable: true, filter: (i: Item) => i.category === 'food' && !i.growMinutes },
  play: { title: 'Pick a toy', empty: "You don't have any toys.", consumable: false, filter: (i: Item) => i.category === 'toy' },
  rest: {
    title: 'Where should we nap?',
    empty: "You don't have a bed yet.",
    consumable: false,
    filter: (i: Item) => i.category === 'furniture' && !!i.restEffects,
  },
} as const;

interface Props {
  pets: PetDTO[];
  selectedId: string | null;
  placements: PlacementDTO[];
  onSelect: (petId: string | null) => void;
  send: SendCommand;
}

/** Care options opened by clicking an individual pet in the room. */
export function PetPanel({ pets, selectedId, placements, onSelect, send }: Props) {
  if (!selectedId) return null;
  const pet = pets.find((p) => p.id === selectedId) ?? pets[0];
  if (!pet) {
    return (
      <Modal title="Your pet" onClose={() => onSelect(null)}>
        <p className="muted">No pets yet!</p>
        <Link to="/adopt" className="btn btn--sun">
          Adopt a pet
        </Link>
      </Modal>
    );
  }
  return (
    <Modal title={pet.name} onClose={() => onSelect(null)}>
      <SelectedPet key={pet.id} pet={pet} placements={placements} send={send} />
    </Modal>
  );
}

function SelectedPet({ pet, placements, send }: { pet: PetDTO; placements: PlacementDTO[]; send: SendCommand }) {
  const catalog = useCatalogLookup();
  const { stats, mood } = useLiveStats(pet);
  const actions = useHouseActions(pet, placements, send);
  const [picking, setPicking] = useState<Picking>(null);
  const [wardrobe, setWardrobe] = useState(false);
  const playWait = useCountdown(pet.playReadyAt, pet.asOf);
  const restWait = useCountdown(pet.restReadyAt, pet.asOf);
  const cuddleWait = useCountdown(pet.activityReadyAt.cuddle ?? null, pet.asOf);
  const tooFull = !!catalog && stats.hunger >= catalog.game.stats.tooFullToEatAt;

  const buttons = [
    { key: 'feed', label: 'Feed', Icon: BowlIcon, color: 'tangerine', wait: 0, note: tooFull ? 'Too full!' : undefined, run: () => setPicking('feed') },
    { key: 'play', label: 'Play', Icon: BallIcon, color: 'berry', wait: playWait, run: () => setPicking('play') },
    { key: 'rest', label: 'Nap', Icon: MoonIcon, color: 'sky', wait: restWait, run: () => setPicking('rest') },
    { key: 'cuddle', label: 'Cuddle', Icon: HeartIcon, color: 'mint', wait: cuddleWait, run: () => actions.cuddle() },
  ];

  return (
    <div className="selected-pet">
      <div className="selected-pet__head">
        <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} mood={mood} size={84} />
        <div>
          <div className="selected-pet__name">{pet.name}</div>
          <div className="muted">
            {catalog?.color(pet.colorId)?.name} {catalog?.speciesById(pet.speciesId)?.name}
          </div>
        </div>
      </div>
      <MoodLine pet={pet} mood={mood} />
      <div className="selected-pet__stats">
        {STAT_KEYS.map((key) => (
          <StatBar key={key} stat={key} value={stats[key]} compact />
        ))}
      </div>
      <div className="house-actions">
        {buttons.map(({ key, label, Icon, color, wait, note, run }) => (
          <button key={key} className={`btn btn--small btn--${color} house-action`} disabled={wait > 0 || !!note || actions.busy} onClick={run}>
            <Icon size={20} />
            <span>{label}</span>
            {(wait > 0 || note) && <small>{note ?? formatCountdown(wait)}</small>}
          </button>
        ))}
      </div>
      <div className="selected-pet__links">
        <button className="btn btn--small btn--plain" onClick={() => setWardrobe(true)}>
          <HatIcon size={18} /> Closet
        </button>
        <Link to={`/pets/${pet.id}`} className="btn btn--small btn--plain">
          Profile
        </Link>
      </div>
      <p className="house-panel__hint">Tip: click furniture in the room to use it.</p>

      {picking && (
        <ItemPicker
          title={PICKERS[picking].title}
          filter={PICKERS[picking].filter}
          emptyMessage={PICKERS[picking].empty}
          consumable={PICKERS[picking].consumable}
          busy={actions.busy}
          onPick={(item) => {
            const which = picking;
            setPicking(null);
            if (which === 'feed') actions.feed(item);
            else if (which === 'play') actions.play(item);
            else actions.rest(item);
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {wardrobe && <Closet pets={[pet]} onClose={() => setWardrobe(false)} />}
    </div>
  );
}
