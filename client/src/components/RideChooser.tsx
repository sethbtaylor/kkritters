// Your rides, parked in a row: pick the one waiting outside, or leave them all parked.
// Shown in the home garage, and at the apartment's parking spot on the street.
import { Link } from 'react-router';
import { useCatalogLookup, useChooseVehicle, useGarage, usePets } from '../api/hooks.ts';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { useToast } from './Toast.tsx';
import { ErrorBox, Loading } from './ui.tsx';

export function RideChooser({ petId, onChosen }: { petId?: string; onChosen?: () => void }) {
  const catalog = useCatalogLookup();
  const garage = useGarage();
  const { data: pets } = usePets();
  const choose = useChooseVehicle();
  const toast = useToast();
  if (!catalog || garage.isLoading) return <Loading />;
  if (garage.error || !garage.data) return <ErrorBox error={garage.error} />;

  const { vehicles: owned, activeVehicle } = garage.data;
  const rider = pets?.find((p) => p.id === petId) ?? pets?.[0];
  const onError = (err: Error) => toast(err.message, 'error');
  const pick = (vehicleId: string | null, message: string) =>
    choose.mutate(vehicleId, {
      onSuccess: () => {
        toast(message);
        onChosen?.();
      },
      onError,
    });

  if (!owned.length) {
    return (
      <div className="ride-chooser ride-chooser--empty">
        <p>No rides parked here yet. The Ride Shop in town sells them!</p>
        <Link to="/town/ride_shop" className="btn btn--sun">
          Go to the Ride Shop
        </Link>
      </div>
    );
  }

  return (
    <div className="ride-chooser">
      {owned.map((id) => {
        const ride = catalog.vehicle(id);
        if (!ride) return null;
        const riding = activeVehicle === id;
        return (
          <div key={id} className={`ride-chooser__bay ${riding ? 'is-riding' : ''}`}>
            <RideAvatar vehicleId={id} pet={riding ? rider : null} width={180} />
            <strong>{ride.name}</strong>
            {riding ? (
              <>
                <span className="garage-card__note">Waiting outside</span>
                <button className="btn btn--plain" disabled={choose.isPending} onClick={() => pick(null, `The ${ride.name} is parked.`)}>
                  Leave it parked
                </button>
              </>
            ) : (
              <button className="btn btn--mint" disabled={choose.isPending} onClick={() => pick(id, `The ${ride.name} is waiting outside.`)}>
                Take this one out
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
