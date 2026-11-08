import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCatalogLookup, useVisitHome } from '../api/hooks.ts';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { RoomPets } from '../house/RoomPets.tsx';
import { RoomView, type DraftPlacement } from '../house/RoomView.tsx';
import { useCellSize } from '../house/useCellSize.ts';
import { FriendButtons } from '../components/Friends.tsx';
import { BackIcon } from '../components/Icons.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';

/** Visiting another player's home (look only). The park itself is on the town street. */
export function ParkPage() {
  const { userId = '' } = useParams();
  return <VisitPage key={userId} userId={userId} />;
}

function VisitPage({ userId }: { userId: string }) {
  const visit = useVisitHome(userId);
  const catalog = useCatalogLookup();
  const [roomId, setRoomId] = useState<string | null>(null);
  const room = visit.data?.rooms.find((r) => r.id === roomId) ?? visit.data?.rooms[0];
  const type = room ? catalog?.roomType(room.roomTypeId) : undefined;
  const { ref, cell } = useCellSize(type?.cols ?? 10, (type?.wallRows ?? 3) + (type?.floorRows ?? 5), 0.6);

  if (visit.isLoading || !catalog) return <Loading />;
  if (visit.error || !visit.data) {
    return (
      <>
        <Link to="/town" className="back-link">
          <BackIcon size={18} /> Back to town
        </Link>
        <ErrorBox error={visit.error ?? new Error("That home isn't available.")} />
      </>
    );
  }
  const { player, rooms, pets } = visit.data;
  const placements: DraftPlacement[] = room?.placements.map((p, i) => ({ ...p, key: `${p.itemId}-${i}` })) ?? [];

  return (
    <>
      <Link to="/town" className="back-link">
        <BackIcon size={18} /> Back to town
      </Link>
      <section className="page-head">
        <h1>{player.displayName}'s home</h1>
        <p>You're visiting, so look but don't touch!</p>
        <FriendButtons player={player} small />
      </section>
      {rooms.length > 1 && (
        <div className="tabs" role="tablist">
          {rooms.map((r) => (
            <button
              key={r.id}
              role="tab"
              aria-selected={r.id === room?.id}
              className={`tab ${r.id === room?.id ? 'is-active' : ''}`}
              onClick={() => setRoomId(r.id)}
            >
              {catalog.roomType(r.roomTypeId)?.name}
            </button>
          ))}
        </div>
      )}
      <div className="room-wrap" ref={ref}>
        {room && type ? (
          <RoomView type={type} wallpaperId={room.wallpaperId} floorId={room.floorId} placements={placements} crops={room.crops} cell={cell}>
            <RoomPets pets={pets} type={type} placements={room.placements} cell={cell} selectedPetId={null} command={null} onPetClick={() => {}} />
          </RoomView>
        ) : (
          <div className="card empty">
            <h2>No rooms yet</h2>
            <p>{player.displayName} hasn't set up their home.</p>
          </div>
        )}
      </div>
      {player.vehicleId && (
        <section className="card park-parked">
          <RideAvatar vehicleId={player.vehicleId} width={170} />
          <span className="muted">{player.displayName}'s {catalog.vehicle(player.vehicleId)?.name} is parked outside.</span>
        </section>
      )}
    </>
  );
}
