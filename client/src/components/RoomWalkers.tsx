// Other players' pets walking around a place (the Park, a shop...), live. Positions arrive about ten times a second;
// a short CSS transition smooths the steps in between.
import { useSyncExternalStore } from 'react';
import type { TownWalkerDTO } from '@kk/shared';
import { PetAvatar } from '../art/PetAvatar.tsx';
import type { WalkerStore } from '../lib/chat.ts';
import { HeartIcon } from './Icons.tsx';

interface Props {
  store: WalkerStore;
  meId: string | undefined;
  cell: number;
  wallRows: number;
  bubbles: Record<string, string>;
  /** user ids of your friends, for the little heart. */
  friendIds: Set<string>;
  onPick: (userId: string) => void;
}

export function RoomWalkers({ store, meId, cell, wallRows, bubbles, friendIds, onPick }: Props) {
  const walkers = useSyncExternalStore(store.subscribe, store.get);
  const size = Math.round(cell * 1.7);
  return (
    <>
      {[...walkers.values()]
        .filter((w) => w.userId !== meId)
        .map((w) => (
          <Walker key={w.userId} w={w} size={size} cell={cell} wallRows={wallRows} bubble={bubbles[w.userId]} friend={friendIds.has(w.userId)} onPick={onPick} />
        ))}
    </>
  );
}

function Walker({ w, size, cell, wallRows, bubble, friend, onPick }: { w: TownWalkerDTO; size: number; cell: number; wallRows: number; bubble?: string; friend: boolean; onPick: (id: string) => void }) {
  return (
    <button
      className="place__npc place__friend place__walker"
      style={{ left: w.x * cell - size / 2, top: (wallRows + w.y) * cell - size * 0.965, width: size, zIndex: 10 + (Math.floor(w.y) + 1) * 2 + 1 }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => onPick(w.userId)}
      aria-label={`${w.displayName} is here`}
    >
      {bubble && <span className="place__bubble place__bubble--chat">{bubble}</span>}
      <span className="town__name">
        {friend && <HeartIcon size={13} />}
        {w.displayName}
      </span>
      <span className="place__flip" style={{ transform: w.facing < 0 ? 'scaleX(-1)' : undefined }}>
        <PetAvatar speciesId={w.pet.speciesId} colorId={w.pet.colorId} outfit={w.pet.outfit} pose={w.moving ? 'walk' : 'idle'} size={size} />
      </span>
    </button>
  );
}
