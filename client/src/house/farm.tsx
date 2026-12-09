// Farm animals in a Barnyard. They're placed like furniture, but while you're not decorating they
// wander around as animals (via RoomPets), and every so often one has an egg to collect.
import type { FarmNestDTO, FurnitureItem, PetDTO, PlacementDTO, RoomDTO } from '@kk/shared';
import { useCatalogLookup, useCollectEgg } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { Modal } from '../components/Modal.tsx';
import { useToast } from '../components/Toast.tsx';
import { formatCountdown } from '../lib/format.ts';
import { useNow } from '../lib/hooks.ts';

const FARM_PREFIX = 'farm:';

export interface FarmAnimal {
  /** Stand-in pet so RoomPets can walk it around. */
  pet: PetDTO;
  placement: PlacementDTO;
  item: FurnitureItem & { farmAnimal: NonNullable<FurnitureItem['farmAnimal']> };
}

export const isFarmPetId = (id: string) => id.startsWith(FARM_PREFIX);

/** Every farm animal placed in the room, each with a stand-in pet that's always happy and healthy. */
export function farmAnimalsIn(placements: PlacementDTO[], furnitureOf: (id: string) => FurnitureItem | undefined): FarmAnimal[] {
  const animals: FarmAnimal[] = [];
  for (const placement of placements) {
    const item = furnitureOf(placement.itemId);
    if (!item?.farmAnimal) continue;
    const { speciesId, colorId } = item.farmAnimal;
    const epoch = new Date(0).toISOString();
    animals.push({
      placement,
      item: item as FarmAnimal['item'],
      pet: {
        id: `${FARM_PREFIX}${placement.x},${placement.y}`,
        name: item.name,
        speciesId,
        colorId,
        stats: { hunger: 100, happiness: 100, health: 100 },
        mood: 'happy',
        sick: false,
        asOf: epoch,
        playReadyAt: null,
        restReadyAt: null,
        outfit: {},
        activityReadyAt: {},
        job: null,
        createdAt: epoch,
      },
    });
  }
  return animals;
}

/** When this animal's next egg is ready (ms), or Infinity if it has no nest yet. */
export function eggReadyAt(animal: FarmAnimal, nests: FarmNestDTO[]) {
  const nest = nests.find((n) => n.x === animal.placement.x && n.y === animal.placement.y);
  return nest ? Date.parse(nest.since) + animal.item.farmAnimal.layMinutes * 60_000 : Infinity;
}

export function EggBadge({ itemId }: { itemId: string }) {
  return (
    <span className="room-pet__egg" aria-label="Egg ready">
      <ItemIcon itemId={itemId} size={26} />
    </span>
  );
}

export function EggMenu({ room, animal, onClose }: { room: RoomDTO; animal: FarmAnimal; onClose: () => void }) {
  const catalog = useCatalogLookup();
  const collect = useCollectEgg(room.id);
  const toast = useToast();
  const now = useNow(1000);
  const { eggId, speciesId, colorId } = animal.item.farmAnimal;
  const eggName = catalog?.item(eggId)?.name ?? 'egg';
  const readyAt = eggReadyAt(animal, room.nests);
  const ready = now >= readyAt;

  const onCollect = () =>
    collect.mutate(
      { x: animal.placement.x, y: animal.placement.y },
      {
        onSuccess: () => {
          toast(`You collected a ${eggName}!`);
          onClose();
        },
        onError: (err) => toast(err.message, 'error'),
      },
    );

  return (
    <Modal title={animal.item.name} onClose={onClose}>
      <div className="egg-menu">
        <PetAvatar speciesId={speciesId} colorId={colorId} pose={ready ? 'hop' : 'idle'} size={110} />
        <p>
          {ready
            ? 'There is a fresh egg waiting in the straw!'
            : Number.isFinite(readyAt)
              ? `Busy making an egg. Ready in ${formatCountdown(readyAt - now)}.`
              : 'Just moved in. Its first egg is on the way!'}
        </p>
        <button type="button" className="btn btn--sun" disabled={!ready || collect.isPending} onClick={onCollect}>
          <ItemIcon itemId={eggId} size={26} /> Collect egg
        </button>
      </div>
    </Modal>
  );
}
