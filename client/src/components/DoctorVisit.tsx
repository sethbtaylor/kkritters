// The exam table at the doctor's office: every pet, and a Treat button for the sick ones.
// The server decides the price, and treats you for free if you can't afford it.
import type { PetDTO } from '@kk/shared';
import { useCatalogLookup, useMe, usePets, useTreat } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { useLiveStats } from '../lib/hooks.ts';
import { useToast } from './Toast.tsx';
import { Coins, Loading, StatBar } from './ui.tsx';

export function DoctorVisit() {
  const { data: pets } = usePets();
  if (!pets) return <Loading />;
  const anySick = pets.some((p) => p.sick);
  return (
    <div className="doctor">
      <p className="muted">
        {anySick ? 'Who is feeling poorly today?' : "Everyone's healthy! Come back if someone catches a cold."}
      </p>
      <ul className="doctor__list">
        {pets.map((pet) => (
          <DoctorRow key={pet.id} pet={pet} />
        ))}
      </ul>
    </div>
  );
}

function DoctorRow({ pet }: { pet: PetDTO }) {
  const catalog = useCatalogLookup();
  const { data: me } = useMe();
  const { stats, mood } = useLiveStats(pet);
  const treat = useTreat();
  const toast = useToast();
  if (!catalog) return null;
  const { price } = catalog.health.doctor;
  const free = price === 0 || (me?.coins ?? 0) < price;
  const plural = catalog.game.currency.plural;

  const visit = () =>
    treat.mutate(pet.id, {
      onSuccess: ({ pet: cured, charged }) =>
        toast(`${cured.name} feels much better! ${charged ? `That was ${charged} ${plural}.` : 'No charge today.'}`),
      onError: (err) => toast(err.message, 'error'),
    });

  return (
    <li className={`doctor__pet ${pet.sick ? 'is-sick' : ''}`}>
      <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} mood={mood} size={72} />
      <div className="doctor__info">
        <strong>{pet.name}</strong>
        <StatBar stat="health" value={stats.health} compact />
      </div>
      {pet.sick ? (
        <button className="btn btn--berry" disabled={treat.isPending} onClick={visit}>
          {free ? (
            'Treat for free'
          ) : (
            <>
              Treat for <Coins amount={price} size={18} />
            </>
          )}
        </button>
      ) : (
        <span className="doctor__ok">Healthy!</span>
      )}
    </li>
  );
}
