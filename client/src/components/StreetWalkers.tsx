// Other players on the town map, live: walking, or driving (and flying) their ride.
import { useSyncExternalStore } from 'react';
import type { ParkPlayerDTO, TownWalkerDTO } from '@kk/shared';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { RideAvatar } from '../art/RideAvatar.tsx';
import type { WalkerStore } from '../lib/chat.ts';
import { HeartIcon } from './Icons.tsx';

/** Pet and ride sizes on the map, in cells (shared with the town page). */
export const PET_CELLS = 1.55;
export const RIDE_CELLS = 2.8;

/** Stacking order on the map: whatever stands further down (nearer to you) is drawn in front. */
export const depth = (y: number) => Math.round(y * 10) + 5;

interface Props {
  store: WalkerStore;
  meId: string | undefined;
  cell: number;
  bubbles: Record<string, string>;
  friendIds: Set<string>;
  onPick: (userId: string) => void;
}

export function StreetWalkers({ store, meId, cell, bubbles, friendIds, onPick }: Props) {
  const walkers = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      {[...walkers.values()]
        // Riders on the Ferris wheel are drawn in their seat.
        .filter((w) => w.userId !== meId && typeof w.seat !== 'number')
        .map((w) => (
          <StreetWalker key={w.userId} w={w} cell={cell} bubble={bubbles[w.userId]} friend={friendIds.has(w.userId)} onPick={onPick} />
        ))}
    </>
  );
}

function StreetWalker({ w, cell, bubble, friend, onPick }: { w: TownWalkerDTO; cell: number; bubble?: string; friend: boolean; onPick: (id: string) => void }) {
  const flip = w.facing < 0 ? 'scaleX(-1)' : undefined;
  const label = (
    <>
      {bubble && <span className="place__bubble place__bubble--chat">{bubble}</span>}
      <span className="town__name">
        {friend && <HeartIcon size={13} />}
        {w.displayName}
      </span>
    </>
  );
  if (w.rideId) {
    const width = RIDE_CELLS * cell;
    const lift = (w.alt ?? 0) * cell;
    return (
      <button
        className={`town__walker town__walker--ride ${w.moving ? 'is-moving' : ''}`}
        style={{ left: w.x * cell - width / 2, top: w.y * cell - width * (2 / 3) - lift, width, zIndex: depth(w.y) + (lift ? 400 : 0) }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onPick(w.userId)}
        aria-label={`${w.displayName} is driving by`}
      >
        {label}
        <div style={{ transform: flip }}>
          <RideAvatar vehicleId={w.rideId} pet={w.pet} width={width} running={w.moving} />
        </div>
      </button>
    );
  }
  const size = PET_CELLS * cell;
  return (
    <button
      className="town__walker"
      style={{ left: w.x * cell - size / 2, top: w.y * cell - size * 0.965, width: size, zIndex: depth(w.y) }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => onPick(w.userId)}
      aria-label={`${w.displayName} is here`}
    >
      {label}
      <div style={{ transform: flip }}>
        <PetAvatar speciesId={w.pet.speciesId} colorId={w.pet.colorId} outfit={w.pet.outfit} pose={w.moving ? 'walk' : 'idle'} size={size} />
      </div>
    </button>
  );
}

/** Players who aren't walking around right now: their pet hangs out at a spot in the park. */
export function ParkStanding({ players, store, spots, cell, friendIds, onPick }: { players: ParkPlayerDTO[]; store: WalkerStore; spots: { x: number; y: number }[]; cell: number; friendIds: Set<string>; onPick: (userId: string) => void }) {
  // Only re-renders when someone arrives or leaves, not on every step.
  const liveKey = useSyncExternalStore(store.subscribe, () => [...store.get().keys()].sort().join(','));
  const live = new Set(liveKey.split(','));
  const size = PET_CELLS * cell * 0.92;
  return (
    <>
      {players
        .filter((p) => p.pet && !live.has(p.id))
        .map((p, i) => {
          const spot = spots[i % spots.length]!;
          const x = spot.x + 0.5 + Math.floor(i / spots.length) * 0.4;
          const y = spot.y + 0.75;
          return (
            <button
              key={p.id}
              className="town__walker town__walker--standing"
              style={{ left: x * cell - size / 2, top: y * cell - size * 0.965, width: size, zIndex: depth(y) }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onPick(p.id)}
              aria-label={`${p.displayName}'s pet is in the park`}
            >
              <span className="town__name">
                {friendIds.has(p.id) && <HeartIcon size={13} />}
                {p.displayName}
              </span>
              <PetAvatar speciesId={p.pet!.speciesId} colorId={p.pet!.colorId} outfit={p.pet!.outfit} pose="idle" size={size} />
            </button>
          );
        })}
    </>
  );
}
