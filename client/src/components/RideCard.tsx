// One ride in the Ride Shop: buy it. Picking which ride to take out happens at home
// (the garage room, or the apartment's parking spot). Prices come from the server.
import { GARAGE_ROOM } from '@kk/shared';
import { useBuyVehicle, useCatalogLookup, useGarage, useHouse, usePets } from '../api/hooks.ts';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { useToast } from './Toast.tsx';
import { Coins, Loading } from './ui.tsx';

export function RideCard({ vehicleId, petId }: { vehicleId: string; petId?: string }) {
  const catalog = useCatalogLookup();
  const garage = useGarage();
  const house = useHouse();
  const { data: pets } = usePets();
  const buy = useBuyVehicle();
  const toast = useToast();
  const ride = catalog?.vehicle(vehicleId);
  if (!catalog || !garage.data || !ride) return <Loading />;

  const { vehicles: owned, activeVehicle, coins } = garage.data;
  const rider = pets?.find((p) => p.id === petId) ?? pets?.[0];
  const has = owned.includes(ride.id);
  const homeGarage = !!house.data && catalog.home(house.data.homeId)?.roomTypeIds.includes(GARAGE_ROOM);
  const where = homeGarage ? 'in your garage at home' : 'at your parking spot by the apartment';

  return (
    <div className={`garage-card ${activeVehicle === ride.id ? 'is-riding' : ''}`}>
      <RideAvatar vehicleId={ride.id} pet={rider} width={240} />
      <p className="muted">{ride.description}</p>
      {!has ? (
        <button
          className="btn btn--sun"
          disabled={coins < ride.price || buy.isPending}
          onClick={() =>
            buy.mutate(ride.id, {
              onSuccess: (g) =>
                toast(g.activeVehicle === ride.id ? `The ${ride.name} is yours! It's waiting outside.` : `The ${ride.name} is yours! Take it out ${where}.`),
              onError: (err) => toast(err.message, 'error'),
            })
          }
        >
          Buy for <Coins amount={ride.price} size={18} />
        </button>
      ) : (
        <p className="garage-card__note">You own this one. Pick which ride to take out {where}.</p>
      )}
    </div>
  );
}
