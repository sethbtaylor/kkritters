import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { STAT_KEYS, type Item, type PetDTO } from '@kk/shared';
import { api } from '../api/client.ts';
import { queryKeys, useCare, useCatalogLookup, usePet, type CareAction } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BackIcon, BallIcon, BowlIcon, HatIcon, MoonIcon } from '../components/Icons.tsx';
import { ItemPicker } from '../components/ItemPicker.tsx';
import { MoodLine } from '../components/MoodLine.tsx';
import { Closet } from '../components/Closet.tsx';
import { useToast } from '../components/Toast.tsx';
import { ErrorBox, Loading, StatBar } from '../components/ui.tsx';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown, useLiveStats } from '../lib/hooks.ts';

export function PetPage() {
  const { petId = '' } = useParams();
  const pet = usePet(petId);
  if (pet.isLoading) return <Loading />;
  if (pet.error || !pet.data) return <ErrorBox error={pet.error ?? new Error('Pet not found')} />;
  return <PetView pet={pet.data} />;
}

const ACTIONS: Record<
  CareAction,
  { label: string; title: string; empty: string; consumable: boolean; filter: (i: Item) => boolean; verb: string }
> = {
  feed: {
    label: 'Feed',
    title: 'What should we eat?',
    empty: "You don't have any food.",
    consumable: true,
    filter: (i) => i.category === 'food' && !i.growMinutes,
    verb: 'gobbled up the',
  },
  play: {
    label: 'Play',
    title: 'Pick a toy',
    empty: "You don't have any toys.",
    consumable: false,
    filter: (i) => i.category === 'toy',
    verb: 'had a blast with the',
  },
  rest: {
    label: 'Rest',
    title: 'Where should we nap?',
    empty: "You don't have a bed yet.",
    consumable: false,
    filter: (i) => i.category === 'furniture' && !!i.restEffects,
    verb: 'took a cozy nap on the',
  },
};

/** Dev builds only (and the server must have DEV_TOOLS=1): age your pets to test decay. */
function DevTimeTravel({ petId }: { petId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const makeSick = async () => {
    try {
      await api.post('/api/dev/make-sick', { petId });
      await qc.invalidateQueries({ queryKey: queryKeys.pets });
      toast('Achoo! Your pet caught a cold.', 'info');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const skip = async (hours: number) => {
    try {
      await api.post('/api/dev/advance-time', { hours });
      await qc.invalidateQueries({ queryKey: queryKeys.pets });
      toast(`Skipped ${hours}h for your pets`, 'info');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  return (
    <div className="dev-bar">
      <strong>Dev time travel:</strong>
      {[1, 6, 24].map((h) => (
        <button key={h} className="btn btn--small btn--plain" onClick={() => skip(h)}>
          +{h}h
        </button>
      ))}
      <button className="btn btn--small btn--plain" onClick={makeSick}>
        Make sick
      </button>
    </div>
  );
}

function PetView({ pet }: { pet: PetDTO }) {
  const catalog = useCatalogLookup();
  const { stats, mood } = useLiveStats(pet);
  const care = useCare(pet.id);
  const toast = useToast();
  const qc = useQueryClient();
  const [picking, setPicking] = useState<CareAction | null>(null);
  const [bounce, setBounce] = useState(0);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const playWait = useCountdown(pet.playReadyAt, pet.asOf);
  const restWait = useCountdown(pet.restReadyAt, pet.asOf);

  const tooFull = !!catalog && stats.hunger >= catalog.game.stats.tooFullToEatAt;
  const species = catalog?.speciesById(pet.speciesId);

  const pick = (item: Item) => {
    if (!picking) return;
    const action = picking;
    care.mutate(
      { action, itemId: item.id },
      {
        onSuccess: (updated) => {
          setPicking(null);
          setBounce((b) => b + 1);
          toast(`${updated.name} ${ACTIONS[action].verb} ${item.name}!`);
        },
        onError: (err) => {
          setPicking(null);
          toast(err.message, 'error');
          void qc.invalidateQueries({ queryKey: queryKeys.pet(pet.id) });
        },
      },
    );
  };

  const buttons: { action: CareAction; Icon: typeof BowlIcon; color: string; wait: number; blocked?: string }[] = [
    { action: 'feed', Icon: BowlIcon, color: 'tangerine', wait: 0, blocked: tooFull ? 'Too full!' : undefined },
    { action: 'play', Icon: BallIcon, color: 'berry', wait: playWait },
    { action: 'rest', Icon: MoonIcon, color: 'sky', wait: restWait },
  ];

  return (
    <div className="pet-page">
      <Link to="/house" className="back-link">
        <BackIcon size={18} /> Back home
      </Link>

      <div className="pet-page__layout">
        <section className="card stage">
          <div className="stage__sky" />
          <div className="stage__floor" />
          <PetAvatar
            speciesId={pet.speciesId}
            colorId={pet.colorId}
            outfit={pet.outfit}
            mood={mood}
            size={240}
            bounceKey={bounce}
            className="stage__pet"
          />
          <button className="btn btn--small btn--plain stage__wardrobe" onClick={() => setWardrobeOpen(true)}>
            <HatIcon size={20} /> Closet
          </button>
        </section>

        <section className="card pet-panel">
          <h1 className="pet-panel__name">{pet.name}</h1>
          <p className="pet-panel__species">
            {catalog?.color(pet.colorId)?.name} {species?.name}
          </p>
          <MoodLine pet={pet} mood={mood} />

          <div className="pet-panel__stats">
            {STAT_KEYS.map((key) => (
              <StatBar key={key} stat={key} value={stats[key]} />
            ))}
          </div>

          <div className="care-buttons">
            {buttons.map(({ action, Icon, color, wait, blocked }) => (
              <button
                key={action}
                className={`btn btn--${color} care-btn`}
                disabled={wait > 0 || !!blocked || care.isPending}
                onClick={() => setPicking(action)}
              >
                <Icon size={30} />
                <span>{ACTIONS[action].label}</span>
                {(wait > 0 || blocked) && <small className="care-btn__wait">{blocked ?? formatCountdown(wait)}</small>}
              </button>
            ))}
          </div>
        </section>
      </div>

      {import.meta.env.DEV && <DevTimeTravel petId={pet.id} />}

      {wardrobeOpen && <Closet pets={[pet]} onClose={() => setWardrobeOpen(false)} />}

      {picking && (
        <ItemPicker
          title={ACTIONS[picking].title}
          filter={ACTIONS[picking].filter}
          emptyMessage={ACTIONS[picking].empty}
          consumable={ACTIONS[picking].consumable}
          busy={care.isPending}
          onPick={pick}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
