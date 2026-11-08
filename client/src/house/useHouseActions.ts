// Care actions done from inside the house. Each one asks the server first; when it succeeds
// the pet acts it out in the room (walks to the food bowl, naps on the bed it used...).
//
// These use mutateAsync on purpose: the furniture menu closes as soon as you click, and
// React Query skips per-call onSuccess callbacks once the caller unmounts, which used to
// swallow the "walk over there" command. Awaiting the promise always runs the follow-up.
import type { FurnitureItem, Item, PetDTO, PlacementDTO, StatEffects } from '@kk/shared';
import { useCare, useCatalogLookup, usePetHouseActions } from '../api/hooks.ts';
import { useToast } from '../components/Toast.tsx';
import { effectList, STAT_LABELS } from '../lib/format.ts';
import type { PetCommand } from './RoomPets.tsx';
import { spotKey } from './RoomView.tsx';

export type SendCommand = (command: Omit<PetCommand, 'id'>) => void;

const describe = (effects: StatEffects | undefined) =>
  effectList(effects)
    .map(({ stat, value }) => `${value > 0 ? '+' : ''}${value} ${STAT_LABELS[stat].toLowerCase()}`)
    .join(', ');

export function useHouseActions(pet: PetDTO | undefined, placements: PlacementDTO[], send: SendCommand) {
  const catalog = useCatalogLookup();
  const care = useCare(pet?.id ?? '');
  const house = usePetHouseActions(pet?.id ?? '');
  const toast = useToast();

  /** The first placed piece of furniture matching `pred`, as a spot key for the pet to walk to. */
  const spotWhere = (pred: (item: FurnitureItem) => boolean) => {
    const p = placements.find((pl) => {
      const item = catalog?.item(pl.itemId);
      return item?.category === 'furniture' && pred(item);
    });
    return p ? spotKey(p) : undefined;
  };

  /** Runs a server action, then the in-room animation and a toast. Errors become a toast. */
  const run = async (action: () => Promise<PetDTO>, then: (p: PetDTO) => void) => {
    try {
      then(await action());
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return {
    busy: care.isPending || house.furniture.isPending || house.cuddle.isPending,

    feed: (food: Item) =>
      run(
        () => care.mutateAsync({ action: 'feed', itemId: food.id }),
        (p) => {
          send({ petId: p.id, pose: 'eat', spot: spotWhere((i) => i.activity?.kind === 'feed'), emote: 'heart' });
          toast(`${p.name} gobbled up the ${food.name}!`);
        },
      ),

    play: (toy: Item) =>
      run(
        () => care.mutateAsync({ action: 'play', itemId: toy.id }),
        (p) => {
          send({ petId: p.id, pose: 'play', spot: spotWhere((i) => i.activity?.kind === 'play'), emote: 'note' });
          toast(`${p.name} had a blast with the ${toy.name}!`);
        },
      ),

    rest: (bed: Item) =>
      run(
        () => care.mutateAsync({ action: 'rest', itemId: bed.id }),
        (p) => {
          send({ petId: p.id, pose: 'nap', spot: spotWhere((i) => i.id === bed.id), emote: 'zzz' });
          toast(`${p.name} curled up on the ${bed.name}. Sweet dreams!`);
        },
      ),

    useFurniture: (placement: PlacementDTO, item: FurnitureItem) => {
      if (item.activity?.kind !== 'boost') return Promise.resolve();
      const { pose, effects } = item.activity;
      return run(
        () => house.furniture.mutateAsync(item.id),
        (p) => {
          send({ petId: p.id, pose, spot: spotKey(placement) });
          toast(`${p.name}: ${describe(effects)}`);
        },
      );
    },

    cuddle: () =>
      run(
        () => house.cuddle.mutateAsync(),
        (p) => {
          send({ petId: p.id, pose: 'cuddle', emote: 'heart' });
          toast(`${p.name} loves cuddles!`);
        },
      ),
  };
}
