import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCatalogLookup, usePets, useVisitHome } from '../api/hooks.ts';
import { UnderwaterContext } from '../art/PetAvatar.tsx';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { buildDoors } from '../house/doors.ts';
import { RoomDoors } from '../house/RoomDoors.tsx';
import { farmAnimalsIn } from '../house/farm.tsx';
import { RoomPets } from '../house/RoomPets.tsx';
import { RoomView, type DraftPlacement } from '../house/RoomView.tsx';
import { RoomWalker } from '../house/RoomWalker.tsx';
import { useCellSize } from '../house/useCellSize.ts';
import { townMemory } from '../town/memory.ts';
import { FriendButtons } from '../components/Friends.tsx';
import { BackIcon } from '../components/Icons.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';

/** Visiting another player's home: walk around and look, but furniture can't be used. */
export function ParkPage() {
  const { userId = '' } = useParams();
  return <VisitPage key={userId} userId={userId} />;
}

function VisitPage({ userId }: { userId: string }) {
  const visit = useVisitHome(userId);
  const catalog = useCatalogLookup();
  const { data: myPets } = usePets();
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [entryCell, setEntryCell] = useState<{ x: number; y: number } | null>(null);
  const room = visit.data?.rooms.find((r) => r.roomTypeId === selectedType) ?? visit.data?.rooms[0];
  const type = room ? catalog?.roomType(room.roomTypeId) : undefined;
  const { ref, cell } = useCellSize(type?.cols ?? 10, (type?.wallRows ?? 3) + (type?.floorRows ?? 5));

  if (visit.isLoading || !catalog) return <Loading />;
  if (visit.error || !visit.data) {
    return (
      <>
        <Link to="/world" className="back-link">
          <BackIcon size={18} /> Back outside
        </Link>
        <ErrorBox error={visit.error ?? new Error("That home isn't available.")} />
      </>
    );
  }
  const { player, rooms, pets, homeId } = visit.data;
  const home = catalog.home(homeId);
  const doors = home ? buildDoors(home, (id) => catalog.roomType(id), (id) => catalog.roomType(id)?.name ?? '', (id) => rooms.find((r) => r.roomTypeId === id)?.doors) : {};
  const roomDoors = type ? (doors[type.id] ?? []) : [];
  const goToRoom = (roomTypeId: string, entry: { x: number; y: number } | null) => {
    setSelectedType(roomTypeId);
    setEntryCell(entry);
  };
  const useDoor = (toRoomTypeId: string) => {
    const back = type ? doors[toRoomTypeId]?.find((d) => d.toRoomTypeId === type.id) : undefined;
    goToRoom(toRoomTypeId, back ? { x: back.enterX, y: back.enterY } : null);
  };
  const myPet = myPets?.find((p) => p.id === townMemory.petId) ?? myPets?.[0];
  const furnitureOf = (id: string) => {
    const item = catalog.item(id);
    return item?.category === 'furniture' ? item : undefined;
  };
  // Farm animals wander around instead of standing still like furniture.
  const farmAnimals = farmAnimalsIn(room?.placements ?? [], furnitureOf);
  const livingPlacements = (room?.placements ?? []).filter((p) => !furnitureOf(p.itemId)?.farmAnimal);
  const placements: DraftPlacement[] = livingPlacements.map((p, i) => ({ ...p, key: `${p.itemId}-${i}` }));

  return (
    <UnderwaterContext.Provider value={!!home?.underwater}>
    <div className={home?.underwater ? 'underwater-home' : undefined}>
      <Link to="/world" className="back-link">
        <BackIcon size={18} /> Back outside
      </Link>
      <section className="page-head">
        <h1>{player.displayName}'s home</h1>
        <p>You're visiting, so look but don't touch! Walk through the doors to see every room.</p>
        <FriendButtons player={player} small />
      </section>
      {rooms.length > 1 && (
        <div className="tabs" role="tablist">
          {rooms.map((r) => (
            <button
              key={r.id}
              role="tab"
              aria-selected={r.roomTypeId === room?.roomTypeId}
              className={`tab ${r.roomTypeId === room?.roomTypeId ? 'is-active' : ''}`}
              onClick={() => goToRoom(r.roomTypeId, null)}
            >
              {catalog.roomType(r.roomTypeId)?.name}
            </button>
          ))}
        </div>
      )}
      <div className="room-wrap" ref={ref}>
        {room && type ? (
          <RoomView type={type} wallpaperId={room.wallpaperId} floorId={room.floorId} placements={placements} crops={room.crops} cell={cell}>
            <RoomPets pets={[...pets, ...farmAnimals.map((a) => a.pet)]} type={type} placements={livingPlacements} cell={cell} selectedPetId={null} command={null} onPetClick={() => {}} />
            <RoomDoors doors={roomDoors} type={type} cell={cell} onUse={(door) => useDoor(door.toRoomTypeId)} />
            {myPet && (
              <RoomWalker
                key={`${room.id}:${myPet.id}`}
                pet={myPet}
                type={type}
                placements={livingPlacements}
                cell={cell}
                start={entryCell ?? { x: Math.floor(type.cols / 2), y: Math.floor(type.floorRows / 2) }}
                doors={roomDoors}
                onUseDoor={useDoor}
              />
            )}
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
    </div>
    </UnderwaterContext.Provider>
  );
}
