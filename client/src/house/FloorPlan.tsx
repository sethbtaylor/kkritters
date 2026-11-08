import type { CSSProperties } from 'react';
import type { Home, PetDTO, RoomDTO } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';

interface Props {
  home: Home;
  rooms: RoomDTO[];
  activeRoomTypeId: string;
  /** Which room each pet is in (room type id). */
  petRoomOf: (pet: PetDTO) => string;
  pets: PetDTO[];
  onPick: (roomTypeId: string) => void;
}

/** Most pet faces shown in one box before it says "+2". */
const MAX_FACES = 4;

/**
 * The home seen from above: every room is a box where homes.json puts it, with the pets
 * that are in it. Tap a box to go to that room; drop a pet on one to move it there.
 */
export function FloorPlan({ home, rooms, activeRoomTypeId, petRoomOf, pets, onPick }: Props) {
  const catalog = useCatalogLookup();
  const cols = Math.max(...home.rooms.map((r) => r.x + r.w));
  const rows = Math.max(...home.rooms.map((r) => r.y + r.h));

  return (
    <div
      className="floor-plan"
      style={{ '--plan-cols': cols, '--plan-rows': rows } as CSSProperties}
      aria-label={`Floor plan of ${home.name}`}
    >
      {home.rooms.map((box) => {
        const type = catalog?.roomType(box.roomTypeId);
        const room = rooms.find((r) => r.roomTypeId === box.roomTypeId);
        if (!type || !room) return null;
        const here = pets.filter((p) => petRoomOf(p) === box.roomTypeId);
        const isActive = box.roomTypeId === activeRoomTypeId;
        return (
          <button
            key={box.roomTypeId}
            type="button"
            className={`floor-plan__room floor-plan__room--${box.roomTypeId} ${isActive ? 'is-active' : ''}`}
            style={{ gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 1} / span ${box.h}` }}
            data-room-drop={box.roomTypeId}
            aria-current={isActive ? 'location' : undefined}
            title={here.length ? `${type.name}: ${here.map((p) => p.name).join(', ')}` : type.name}
            onClick={() => onPick(box.roomTypeId)}
          >
            <span className="floor-plan__name">{type.name}</span>
            {isActive && <span className="floor-plan__here">You are here</span>}
            {here.length > 0 && (
              <span className="floor-plan__pets">
                {here.slice(0, MAX_FACES).map((pet) => (
                  <PetAvatar key={pet.id} speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} size={34} className="floor-plan__pet" />
                ))}
                {here.length > MAX_FACES && <span className="floor-plan__more">+{here.length - MAX_FACES}</span>}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
