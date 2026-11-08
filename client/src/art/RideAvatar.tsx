import type { ClothingSlot } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { assetUrl, useManifest } from './manifest.ts';
import { PetAvatar } from './PetAvatar.tsx';

interface Props {
  vehicleId: string;
  pet?: { speciesId: string; colorId: string; outfit?: Partial<Record<ClothingSlot, string>> } | null;
  /** Width in px; height follows the art (3:2). */
  width?: number;
  className?: string;
  /** Spins the rotor, if the ride has one (engine on). */
  running?: boolean;
}

/** A vehicle with a pet riding in it: back layer, then the pet, then the front bodywork (and a rotor). */
export function RideAvatar({ vehicleId, pet, width = 240, className = '', running = false }: Props) {
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const art = manifest?.vehicles[vehicleId];
  const name = catalog?.vehicle(vehicleId)?.name ?? vehicleId;
  if (!art) return null;
  const petSize = (art.seat.width / 100) * width;
  return (
    <div className={`ride ${className}`} style={{ width, height: (width * 2) / 3 }} role="img" aria-label={name}>
      <img className="ride__layer" src={assetUrl(art.back)} alt="" draggable={false} />
      {pet && (
        <div
          className="ride__pet"
          style={{
            left: `calc(${art.seat.x}% - ${petSize / 2}px)`,
            // The pet's feet sit at seat.y; the front layer hides its legs.
            top: `calc(${art.seat.y}% - ${petSize * 0.96}px)`,
          }}
        >
          <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose="idle" size={petSize} />
        </div>
      )}
      <img className="ride__layer" src={assetUrl(art.front)} alt="" draggable={false} />
      {art.rotor && (
        <img
          className={`ride__layer ride__rotor ${running ? 'is-spinning' : ''}`}
          src={assetUrl(art.rotor.src)}
          alt=""
          draggable={false}
          style={{ transformOrigin: `${art.rotor.x}% 0` }}
        />
      )}
    </div>
  );
}
