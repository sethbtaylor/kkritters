// The little menu that pops up when you click a piece of furniture in the house.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FurnitureItem, GardenCropDTO, PetDTO, PlacementDTO, StatEffects } from '@kk/shared';
import { useCatalogLookup, useHarvestCrop, usePlantCrop } from '../api/hooks.ts';
import { useManifest } from '../art/manifest.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { Closet } from '../components/Closet.tsx';
import { CloseIcon } from '../components/Icons.tsx';
import { ItemPicker } from '../components/ItemPicker.tsx';
import { EffectChips } from '../components/ui.tsx';
import { useToast } from '../components/Toast.tsx';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown, useLiveStats, useNow } from '../lib/hooks.ts';
import { useHouseActions, type SendCommand } from './useHouseActions.ts';

interface Props {
  placement: PlacementDTO;
  item: FurnitureItem;
  /** Where the click happened (viewport pixels). */
  x: number;
  y: number;
  pets: PetDTO[];
  pet: PetDTO | undefined;
  onSelectPet: (petId: string) => void;
  placements: PlacementDTO[];
  toggled: boolean;
  onToggle: () => void;
  send: SendCommand;
  roomId: string;
  crops: GardenCropDTO[];
  onClose: () => void;
}

export function ItemMenu({ placement, item, x, y, pets, pet, onSelectPet, placements, toggled, onToggle, send, roomId, crops, onClose }: Props) {
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [picking, setPicking] = useState<'feed' | 'play' | null>(null);
  const [planting, setPlanting] = useState(false);
  const [dressing, setDressing] = useState(false);
  const plant = usePlantCrop(roomId);
  const harvest = useHarvestCrop(roomId);
  const toast = useToast();
  const now = useNow();
  const crop = crops.find((c) => c.x === placement.x && c.y === placement.y);
  const seed = crop ? catalog?.item(crop.seedId) : undefined;
  const readyAt = crop && seed?.category === 'food' && seed.growMinutes ? new Date(crop.plantedAt).getTime() + seed.growMinutes * 60_000 : 0;
  const actions = useHouseActions(pet, placements, send);
  const live = useLiveStats(pet ?? FALLBACK_PET);
  const restWait = useCountdown(pet?.restReadyAt ?? null, pet?.asOf ?? new Date().toISOString());
  const playWait = useCountdown(pet?.playReadyAt ?? null, pet?.asOf ?? new Date().toISOString());
  const boostWait = useCountdown(pet?.activityReadyAt[item.id] ?? null, pet?.asOf ?? new Date().toISOString());
  const toggle = manifest?.items[item.id]?.toggle;

  // Keep the menu on screen.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(window.innerWidth - width - 8, x - width / 2)),
      top: Math.max(8, Math.min(window.innerHeight - height - 8, y + 14)),
    });
  }, [x, y]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: PointerEvent) => {
      if (!picking && !planting && !dressing && ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose, picking, planting, dressing]);

  const tooFull = !!catalog && !!pet && live.stats.hunger >= catalog.game.stats.tooFullToEatAt;
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const activity = item.activity;
  const options: { label: string; wait: number; note?: string; run: () => void; effects?: StatEffects }[] = [];
  if (pet && item.restEffects) options.push({ label: 'Take a nap', wait: restWait, run: act(() => actions.rest(item)), effects: item.restEffects });
  if (pet && activity?.kind === 'boost') {
    options.push({ label: activity.label, wait: boostWait, run: act(() => actions.useFurniture(placement, item)), effects: activity.effects });
  }
  if (pet && activity?.kind === 'feed') options.push({ label: activity.label, wait: 0, note: tooFull ? 'Too full!' : undefined, run: () => setPicking('feed') });
  if (pet && activity?.kind === 'play') options.push({ label: activity.label, wait: playWait, run: () => setPicking('play') });
  const gardenAction = item.gardenPlot
    ? crop
      ? { label: now >= readyAt ? 'Harvest crop' : `Growing · ${Math.ceil((readyAt - now) / 60_000)} min`, disabled: now < readyAt || harvest.isPending, run: () => harvest.mutate({ x: placement.x, y: placement.y }, { onSuccess: onClose, onError: (err) => toast(err.message, 'error') }) }
      : { label: 'Plant seeds', disabled: false, run: () => setPlanting(true) }
    : null;

  return createPortal(
    <>
      <div ref={ref} className="item-menu card" style={pos} role="dialog" aria-label={item.name}>
        <header className="item-menu__head">
          <strong>{item.name}</strong>
          <button className="icon-btn icon-btn--small" onClick={onClose} aria-label="Close">
            <CloseIcon size={14} />
          </button>
        </header>
        <p className="item-menu__desc">{item.description}</p>

        {options.length > 0 && pets.length > 1 && (
          <div className="item-menu__pets" aria-label="Which pet?">
            {pets.map((p) => (
              <button
                key={p.id}
                className={`item-menu__pet ${p.id === pet?.id ? 'is-selected' : ''}`}
                onClick={() => onSelectPet(p.id)}
                title={p.name}
              >
                <PetAvatar speciesId={p.speciesId} colorId={p.colorId} pose="idle" size={34} />
              </button>
            ))}
          </div>
        )}

        <div className="item-menu__actions">
          {options.map((o) => (
            <button key={o.label} className="btn btn--small btn--sun item-menu__action" disabled={o.wait > 0 || !!o.note || actions.busy} onClick={o.run}>
              <span>
                {pet && pets.length > 1 ? `${pet.name}: ` : ''}
                {o.label}
              </span>
              {o.wait > 0 || o.note ? <small>{o.note ?? `in ${formatCountdown(o.wait)}`}</small> : <EffectChips effects={o.effects} />}
            </button>
          ))}
          {toggle && (
            <button className="btn btn--small btn--plain item-menu__action" onClick={act(onToggle)}>
              {toggled ? toggle.on : toggle.off}
            </button>
          )}
          {gardenAction && <button className="btn btn--small btn--sun item-menu__action" disabled={gardenAction.disabled} onClick={gardenAction.run}>{gardenAction.label}</button>}
          {item.closet && pet && (
            <button className="btn btn--small btn--sun item-menu__action" onClick={() => setDressing(true)}>
              Open the closet
            </button>
          )}
          {options.length === 0 && !toggle && !gardenAction && !item.closet && <p className="muted">It looks lovely here.</p>}
        </div>
        {!pet && (activity || item.restEffects || item.closet) && <p className="muted">Adopt a pet to use this!</p>}
      </div>
      {picking && (
        <ItemPicker
          title={picking === 'feed' ? 'What should we eat?' : 'Pick a toy'}
          filter={(i) => picking === 'feed' ? i.category === 'food' && !i.growMinutes : i.category === 'toy'}
          emptyMessage={picking === 'feed' ? "You don't have any food." : "You don't have any toys."}
          consumable={picking === 'feed'}
          busy={actions.busy}
          onPick={(chosen) => {
            if (picking === 'feed') actions.feed(chosen);
            else actions.play(chosen);
            setPicking(null);
            onClose();
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {dressing && (
        <Closet
          pets={pets}
          petId={pet?.id}
          closetId={item.id}
          onClose={() => {
            setDressing(false);
            onClose();
          }}
        />
      )}
      {planting && <ItemPicker title="Choose seeds" filter={(i) => i.category === 'food' && !!i.growMinutes && !!i.produceId} emptyMessage="You don't have any seeds. Visit the shop!" consumable busy={plant.isPending} onPick={(chosen) => { if (chosen.category !== 'food') return; plant.mutate({ x: placement.x, y: placement.y, seedId: chosen.id }, { onSuccess: () => { setPlanting(false); onClose(); }, onError: (err) => toast(err.message, 'error') }); }} onClose={() => setPlanting(false)} />}
    </>,
    document.body,
  );
}

// useLiveStats needs a pet; this stands in when there are none.
const FALLBACK_PET: PetDTO = {
  id: '',
  name: '',
  speciesId: '',
  colorId: '',
  stats: { hunger: 0, happiness: 0, health: 0 },
  mood: 'okay',
  sick: false,
  asOf: new Date(0).toISOString(),
  playReadyAt: null,
  restReadyAt: null,
  outfit: {},
  activityReadyAt: {},
  job: null,
  createdAt: new Date(0).toISOString(),
};
