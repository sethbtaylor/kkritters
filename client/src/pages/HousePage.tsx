import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  footprintOf,
  layoutProblems,
  nextRotation,
  rowsFor,
  GARAGE_ROOM,
  type DecorItem,
  type DoorSpots,
  type FurnitureItem,
  type Item,
  type PetDTO,
  type RoomDTO,
  type RoomType,
} from '@kk/shared';
import { useCatalogLookup, useHomePets, useHouse, useInventory, useSaveRoom } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { UnderwaterContext } from '../art/PetAvatar.tsx';
import { buildDoors, doorCells, type RoomDoor } from '../house/doors.ts';
import { blocksDoor, RoomDoors } from '../house/RoomDoors.tsx';
import { EggBadge, eggReadyAt, EggMenu, farmAnimalsIn, isFarmPetId, type FarmAnimal } from '../house/farm.tsx';
import { FloorPlan } from '../house/FloorPlan.tsx';
import { ItemMenu } from '../house/ItemMenu.tsx';
import { PetPanel } from '../house/PetPanel.tsx';
import { RoomPets, type PetCommand } from '../house/RoomPets.tsx';
import { RoomView, spotKey, type DraftPlacement, type Ghost } from '../house/RoomView.tsx';
import { RoomWalker } from '../house/RoomWalker.tsx';
import { useCellSize } from '../house/useCellSize.ts';
import type { SendCommand } from '../house/useHouseActions.ts';
import { BackIcon } from '../components/Icons.tsx';
import { Link, useSearchParams } from 'react-router';
import { RideChooser } from '../components/RideChooser.tsx';
import { useToast } from '../components/Toast.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { useNow } from '../lib/hooks.ts';

interface Draft {
  wallpaperId: string | null;
  floorId: string | null;
  placements: DraftPlacement[];
  doors: DoorSpots;
}

interface DragState {
  itemId: string;
  rotation: number;
  fromKey: string | null;
  startX: number;
  startY: number;
  moved: boolean;
}

let keySeq = 0;
const newKey = () => `p${++keySeq}`;
const doorSpotsOf = (doors: RoomDoor[]): DoorSpots => Object.fromEntries(doors.map((d) => [d.toRoomTypeId, d.pos]));
const toDraft = (room: RoomDTO, doors: RoomDoor[]): Draft => ({
  wallpaperId: room.wallpaperId,
  floorId: room.floorId,
  placements: room.placements.map((p) => ({ ...p, key: newKey() })),
  doors: doorSpotsOf(doors),
});

/** Furniture switched on in a room (lamp lit, curtains closed), remembered in this browser. */
function useToggles(roomId: string): [Set<string>, (spot: string) => void] {
  const storageKey = `kk:toggles:${roomId}`;
  const [on, setOn] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const flip = useCallback(
    (spot: string) =>
      setOn((current) => {
        const next = new Set(current);
        if (next.has(spot)) next.delete(spot);
        else next.add(spot);
        try {
          localStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          // storage unavailable (private mode): just don't remember
        }
        return next;
      }),
    [storageKey],
  );
  return [on, flip];
}

/** Which room each pet was last moved to (pet id -> room type id), remembered in this browser. */
function usePetRooms(): [Record<string, string>, (petId: string, roomTypeId: string) => void] {
  const storageKey = 'kk:pet-rooms';
  const [petRooms, setPetRooms] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });
  const move = useCallback((petId: string, roomTypeId: string) => {
    setPetRooms((current) => {
      const next = { ...current, [petId]: roomTypeId };
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // storage unavailable (private mode): just don't remember
      }
      return next;
    });
  }, []);
  return [petRooms, move];
}

export function HousePage() {
  const catalog = useCatalogLookup();
  const house = useHouse();
  const { pets } = useHomePets();
  // "?room=garage" (from the parking sign on the street) opens that room first.
  const [params] = useSearchParams();
  const [selectedType, setSelectedType] = useState<string | null>(() => params.get('room'));
  const [entryCell, setEntryCell] = useState<{ x: number; y: number } | null>(null);
  const [petRooms, movePetToRoom] = usePetRooms();
  const [mapOpen, setMapOpen] = useState(false);

  if (!catalog || house.isLoading) return <Loading />;
  if (house.error || !house.data) return <ErrorBox error={house.error} />;

  const { rooms, homeId } = house.data;
  const home = catalog.home(homeId);
  const doors = home
    ? buildDoors(home, (id) => catalog.roomType(id), (id) => catalog.roomType(id)?.name ?? '', (id) => rooms.find((r) => r.roomTypeId === id)?.doors)
    : {};
  const goToRoom = (roomTypeId: string, entry: { x: number; y: number } | null) => {
    setSelectedType(roomTypeId);
    setEntryCell(entry);
  };
  const useDoor = (fromRoomTypeId: string, toRoomTypeId: string) => {
    const back = doors[toRoomTypeId]?.find((d) => d.toRoomTypeId === fromRoomTypeId);
    goToRoom(toRoomTypeId, back ? { x: back.enterX, y: back.enterY } : null);
  };
  const roomIds = rooms.map((r) => r.roomTypeId);
  const activeRoom = rooms.find((r) => r.roomTypeId === selectedType) ?? rooms[0];
  const activeType = activeRoom && catalog.roomType(activeRoom.roomTypeId);
  // A pet stays where it was moved if that room is in this home; otherwise pets are spread over the rooms.
  const petRoomOf = (pet: PetDTO): string => {
    const saved = petRooms[pet.id];
    if (saved && roomIds.includes(saved)) return saved;
    const index = pets?.findIndex((p) => p.id === pet.id) ?? 0;
    return roomIds[Math.max(0, index) % Math.max(1, roomIds.length)] ?? '';
  };

  return (
    <UnderwaterContext.Provider value={!!home?.underwater}>
    <div className={home?.underwater ? 'underwater-home' : undefined}>
      <Link to="/world" className="back-link">
        <BackIcon size={18} /> Back outside
      </Link>
      <section className="page-head">
        <h1>{home?.name ?? 'My Home'}</h1>
        <p>Decorate your rooms. Your pets will love it!</p>
        <p className="muted">Want more rooms? The Real Estate Office in town has homes for sale.</p>
      </section>

      {home && activeRoom && (
        <div className="tabs">
          <button
            className={`tab tab--map ${mapOpen ? 'is-open' : ''}`}
            aria-expanded={mapOpen}
            onClick={() => setMapOpen((open) => !open)}
          >
            Floor plan <span aria-hidden="true">{mapOpen ? '▴' : '▾'}</span>
          </button>
        </div>
      )}

      {mapOpen && home && activeRoom && (
        <FloorPlan
          home={home}
          rooms={rooms}
          activeRoomTypeId={activeRoom.roomTypeId}
          pets={pets ?? []}
          petRoomOf={petRoomOf}
          onPick={(roomTypeId) => {
            goToRoom(roomTypeId, null);
            setMapOpen(false);
          }}
        />
      )}

      {activeRoom && activeType ? (
        <>
          <RoomPanel
            key={activeRoom.id}
            room={activeRoom}
            type={activeType}
            petRoomOf={petRoomOf}
            onMovePetToRoom={movePetToRoom}
            doors={doors[activeType.id] ?? []}
            entryCell={entryCell}
            onUseDoor={(toRoomTypeId) => useDoor(activeType.id, toRoomTypeId)}
          />
          {activeType.id === GARAGE_ROOM && (
            <section className="card home-garage">
              <h2>Parked in your garage</h2>
              <p className="muted">Pick which ride waits outside on the street. New rides come from the Ride Shop in town.</p>
              <RideChooser />
            </section>
          )}
        </>
      ) : (
        <ErrorBox error={new Error("This home doesn't have any rooms.")} />
      )}
    </div>
    </UnderwaterContext.Provider>
  );
}

function RoomPanel({
  room,
  type,
  petRoomOf,
  onMovePetToRoom,
  doors,
  entryCell,
  onUseDoor,
}: {
  room: RoomDTO;
  type: RoomType;
  petRoomOf: (pet: PetDTO) => string;
  onMovePetToRoom: (petId: string, roomTypeId: string) => void;
  doors: RoomDoor[];
  entryCell: { x: number; y: number } | null;
  onUseDoor: (toRoomTypeId: string) => void;
}) {
  const catalog = useCatalogLookup()!;
  const { pets, atWork } = useHomePets();
  const { data: inventory } = useInventory();
  const save = useSaveRoom();
  const toast = useToast();
  const { ref: wrapRef, cell } = useCellSize(type.cols, type.wallRows + type.floorRows);
  const roomRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const stopDrag = useRef<(() => void) | null>(null);

  // ---- living in the room (not editing) ----
  const [selectedPetId, setSelectedPetId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ placement: DraftPlacement; item: FurnitureItem; x: number; y: number } | null>(null);
  const [toggled, setToggled] = useToggles(room.id);
  const [active, setActive] = useState<Set<string>>(() => new Set());
  const [command, setCommand] = useState<PetCommand | null>(null);
  const send = useCallback<SendCommand>((c) => setCommand({ ...c, id: Date.now() + Math.random() }), []);
  // buildDoors makes fresh objects each render; only a real change of spots should rebuild the saved layout.
  const doorsKey = JSON.stringify(doorSpotsOf(doors));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => toDraft(room, doors), [room, doorsKey]);
  const selectedPet = pets?.find((p) => p.id === selectedPetId) ?? pets?.[0];

  const poke = (key: string) => {
    setActive((s) => new Set(s).add(key));
    setTimeout(() => setActive((s) => {
      const next = new Set(s);
      next.delete(key);
      return next;
    }), 2600);
  };

  const editing = draft !== null;
  const shown = draft ?? saved;
  // While decorating, doors sit wherever they've been dragged to in the draft.
  const shownDoors = useMemo(
    () => (draft ? doors.map((d) => ({ ...d, pos: draft.doors[d.toRoomTypeId] ?? d.pos, ...doorCells(d.side, draft.doors[d.toRoomTypeId] ?? d.pos, type) })) : doors),
    [draft, doors, type],
  );
  const [draggingDoor, setDraggingDoor] = useState<string | null>(null);
  const furnitureOf = useCallback(
    (id: string): FurnitureItem | undefined => {
      const item = catalog.item(id);
      return item?.category === 'furniture' ? item : undefined;
    },
    [catalog],
  );

  // ---- farm animals (Barnyard): placed like furniture, but they wander and lay eggs ----
  const farmAnimals = useMemo(() => farmAnimalsIn(saved.placements, furnitureOf), [saved, furnitureOf]);
  const livingPlacements = useMemo(() => saved.placements.filter((p) => !furnitureOf(p.itemId)?.farmAnimal), [saved, furnitureOf]);
  const [eggAnimal, setEggAnimal] = useState<FarmAnimal | null>(null);
  const now = useNow(farmAnimals.length ? 1000 : 60_000);
  const farmAt = (petId: string) => farmAnimals.find((a) => a.pet.id === petId);

  // ---- availability: owned - in use elsewhere - used in this draft ----
  const savedHere = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (id: string | null) => id && counts.set(id, (counts.get(id) ?? 0) + 1);
    room.placements.forEach((p) => bump(p.itemId));
    bump(room.wallpaperId);
    bump(room.floorId);
    return counts;
  }, [room]);

  const available = useCallback(
    (itemId: string) => {
      const entry = inventory?.find((e) => e.itemId === itemId);
      if (!entry || !draft) return 0;
      const elsewhere = entry.inUse - (savedHere.get(itemId) ?? 0);
      const inDraft =
        draft.placements.filter((p) => p.itemId === itemId).length +
        (draft.wallpaperId === itemId ? 1 : 0) +
        (draft.floorId === itemId ? 1 : 0);
      return entry.quantity - elsewhere - inDraft;
    },
    [inventory, draft, savedHere],
  );

  const dirty =
    !!draft &&
    JSON.stringify([draft.wallpaperId, draft.floorId, draft.placements.map(({ key: _k, ...p }) => p), draft.doors]) !==
      JSON.stringify([room.wallpaperId, room.floorId, room.placements, saved.doors]);

  // ---- geometry helpers ----
  const fits = useCallback(
    (candidate: { itemId: string; x: number; y: number; rotation: number }, ignoreKey: string | null) => {
      if (!draft) return false;
      const others = draft.placements.filter((p) => p.key !== ignoreKey);
      const all = [...others, candidate];
      if (layoutProblems(all, type, furnitureOf).some((p) => p.index === all.length - 1)) return false;
      const item = furnitureOf(candidate.itemId);
      return !item || !shownDoors.some((door) => blocksDoor(item, candidate, door, type));
    },
    [draft, type, furnitureOf, shownDoors],
  );

  /** Snaps a pointer position to the grid cell an item would occupy (centered on the pointer). */
  const cellAt = useCallback(
    (clientX: number, clientY: number, item: FurnitureItem, rotation: number) => {
      const rect = roomRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const margin = cell * 0.6;
      if (px < -margin || py < -margin || px > rect.width + margin || py > rect.height + margin) return null;
      const { w, h } = footprintOf(item, rotation);
      const rows = rowsFor(item.placement, type);
      const top = item.placement === 'wall' ? 0 : type.wallRows * cell;
      const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
      return {
        x: clamp(Math.round(px / cell - w / 2), type.cols - w),
        y: clamp(Math.round((py - top) / cell - h / 2), rows - h),
      };
    },
    [cell, type],
  );

  // ---- editing actions ----
  const startEditing = () => {
    setDraft(toDraft(room, doors));
    setSelectedKey(null);
    setArmed(null);
  };

  const cancel = () => {
    if (dirty && !window.confirm('Throw away your changes?')) return;
    setDraft(null);
    setSelectedKey(null);
    setArmed(null);
  };

  const commitSave = () => {
    if (!draft) return;
    save.mutate(
      {
        roomId: room.id,
        body: {
          wallpaperId: draft.wallpaperId,
          floorId: draft.floorId,
          placements: draft.placements.map(({ itemId, x, y, rotation }) => ({ itemId, x, y, rotation })),
          doors: draft.doors,
        },
      },
      {
        onSuccess: () => {
          setDraft(null);
          setSelectedKey(null);
          toast(`${type.name} saved!`);
        },
        onError: (err) => toast(err.message, 'error'),
      },
    );
  };

  const place = (itemId: string, x: number, y: number, rotation: number, fromKey: string | null) => {
    if (fromKey) {
      setDraft((d) => (d ? { ...d, placements: d.placements.map((p) => (p.key === fromKey ? { ...p, x, y } : p)) } : d));
      return;
    }
    const key = newKey();
    setDraft((d) => (d ? { ...d, placements: [...d.placements, { key, itemId, x, y, rotation }] } : d));
    setSelectedKey(key);
  };

  const removeSelected = useCallback(() => {
    if (!selectedKey) return;
    setDraft((d) => (d ? { ...d, placements: d.placements.filter((p) => p.key !== selectedKey) } : d));
    setSelectedKey(null);
  }, [selectedKey]);

  const turnSelected = useCallback(() => {
    const p = draft?.placements.find((pl) => pl.key === selectedKey);
    if (!p) return;
    const rotation = nextRotation(p.rotation);
    if (!fits({ ...p, rotation }, p.key)) {
      toast("There's no room to turn it here.", 'info');
      return;
    }
    setDraft((d) => (d ? { ...d, placements: d.placements.map((pl) => (pl.key === p.key ? { ...pl, rotation } : pl)) } : d));
  }, [draft, selectedKey, fits, toast]);

  // Keyboard shortcuts while editing.
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'r' || e.key === 'R') turnSelected();
      else if (e.key === 'Delete' || e.key === 'Backspace') removeSelected();
      else if (e.key === 'Escape') {
        setSelectedKey(null);
        setArmed(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, turnSelected, removeSelected]);

  // ---- dragging ----
  // Window listeners are attached the moment the pointer goes down, and the drag's progress
  // lives in a plain object, so even a very quick drag-and-release is never missed.
  const latest = useRef({ cellAt, fits, place });
  latest.current = { cellAt, fits, place };
  useEffect(() => () => stopDrag.current?.(), []);

  const startDrag = (start: DragState) => {
    const item = furnitureOf(start.itemId);
    if (!item) return;
    stopDrag.current?.();
    const d = { ...start };
    const spotFor = (e: PointerEvent) => latest.current.cellAt(e.clientX, e.clientY, item, d.rotation);

    const onMove = (e: PointerEvent) => {
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) {
        d.moved = true;
        if (d.fromKey) setDraggingKey(d.fromKey);
      }
      if (!d.moved) return;
      const spot = spotFor(e);
      setGhost(
        spot
          ? { itemId: d.itemId, rotation: d.rotation, ...spot, valid: latest.current.fits({ itemId: d.itemId, rotation: d.rotation, ...spot }, d.fromKey) }
          : null,
      );
    };
    const onUp = (e: PointerEvent) => {
      stop();
      if (!d.moved) {
        if (d.fromKey) setSelectedKey((k) => (k === d.fromKey ? null : d.fromKey));
        return;
      }
      const spot = spotFor(e);
      if (spot && latest.current.fits({ itemId: d.itemId, rotation: d.rotation, ...spot }, d.fromKey)) {
        latest.current.place(d.itemId, spot.x, spot.y, d.rotation, d.fromKey);
      } else if (!spot && d.fromKey) {
        // Dragged out of the room: put it back in the tray.
        setDraft((dr) => (dr ? { ...dr, placements: dr.placements.filter((p) => p.key !== d.fromKey) } : dr));
        setSelectedKey(null);
      }
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      stopDrag.current = null;
      setDraggingKey(null);
      setGhost(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    stopDrag.current = stop;
  };

  // Sliding a door along its wall: it hops to the cell under the pointer when that spot is free.
  const latestDoors = useRef({ shownDoors, draft });
  latestDoors.current = { shownDoors, draft };
  const startDoorDrag = (door: RoomDoor) => {
    stopDrag.current?.();
    setSelectedKey(null);
    setArmed(null);
    setDraggingDoor(door.id);
    const onMove = (e: PointerEvent) => {
      const rect = roomRef.current?.getBoundingClientRect();
      const { shownDoors: all, draft: dr } = latestDoors.current;
      if (!rect || !dr) return;
      const along = door.side === 'north' || door.side === 'south';
      const len = along ? type.cols : type.floorRows;
      const raw = along ? (e.clientX - rect.left) / cell : (e.clientY - rect.top) / cell - type.wallRows;
      const pos = Math.max(0, Math.min(len - 1, Math.floor(raw)));
      if (pos === dr.doors[door.toRoomTypeId]) return;
      if (all.some((d) => d.id !== door.id && d.side === door.side && d.pos === pos)) return;
      const moved = { ...door, pos, ...doorCells(door.side, pos, type) };
      const blocked = dr.placements.some((p) => {
        const item = furnitureOf(p.itemId);
        return item && blocksDoor(item, p, moved, type);
      });
      if (blocked) return;
      setDraft((d) => (d ? { ...d, doors: { ...d.doors, [door.toRoomTypeId]: pos } } : d));
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      stopDrag.current = null;
      setDraggingDoor(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    stopDrag.current = stop;
  };

  const onItemPointerDown = (key: string, e: ReactPointerEvent) => {
    if (!editing) return;
    e.stopPropagation();
    e.preventDefault();
    const p = draft!.placements.find((pl) => pl.key === key)!;
    setArmed(null);
    startDrag({ itemId: p.itemId, rotation: p.rotation, fromKey: key, startX: e.clientX, startY: e.clientY, moved: false });
  };

  const onTrayPointerDown = (itemId: string, e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse' || available(itemId) <= 0) return;
    e.preventDefault(); // no text selection while dragging
    startDrag({ itemId, rotation: 0, fromKey: null, startX: e.clientX, startY: e.clientY, moved: false });
  };

  const onBackgroundPointerDown = (e: ReactPointerEvent) => {
    if (!editing) return;
    if (!armed) {
      setSelectedKey(null);
      return;
    }
    const item = furnitureOf(armed);
    if (!item) return;
    const spot = cellAt(e.clientX, e.clientY, item, 0);
    if (!spot) return;
    if (!fits({ itemId: armed, rotation: 0, ...spot }, null)) {
      toast("That doesn't fit there.", 'info');
      return;
    }
    place(armed, spot.x, spot.y, 0, null);
    if (available(armed) <= 1) setArmed(null);
  };

  // ---- tray contents ----
  const ownedItems = (inventory ?? [])
    .map((e) => catalog.item(e.itemId))
    .filter((i): i is Item => !!i);
  const trayFurniture = ownedItems.filter((i): i is FurnitureItem => i.category === 'furniture');
  const decorOptions = (surface: 'wall' | 'floor') =>
    ownedItems.filter((i): i is DecorItem => i.category === 'decor' && i.surface === surface);
  const selected = draft?.placements.find((p) => p.key === selectedKey);
  const selectedItem = selected ? furnitureOf(selected.itemId) : undefined;

  return (
    <div className={`house ${editing ? 'house--editing' : 'house--living'}`}>
      <div className="house__main">
        <div className="room-wrap" ref={wrapRef}>
          <RoomView
            ref={roomRef}
            type={type}
            wallpaperId={shown.wallpaperId}
            floorId={shown.floorId}
            placements={editing ? shown.placements : livingPlacements}
            cell={cell}
            editing={editing}
            selectedKey={selectedKey}
            draggingKey={draggingKey}
            ghost={ghost}
            onItemPointerDown={onItemPointerDown}
            onBackgroundPointerDown={onBackgroundPointerDown}
            onItemClick={
              editing
                ? undefined
                : (placement, item, e) => {
                    poke(spotKey(placement));
                    setMenu({ placement, item, x: e.clientX, y: e.clientY });
                  }
            }
            toggled={toggled}
            active={active}
            crops={room.crops}
          >
            {!editing && pets && (
              <>
                <RoomPets
                  pets={[...pets.filter((pet) => petRoomOf(pet) === type.id && pet.id !== selectedPet?.id), ...farmAnimals.map((a) => a.pet)]}
                  type={type}
                  placements={livingPlacements}
                  cell={cell}
                  selectedPetId={null}
                  command={command}
                  onPetClick={(petId) => {
                    const animal = farmAt(petId);
                    if (animal) setEggAnimal(animal);
                    else setSelectedPetId(petId);
                  }}
                  onMoveToRoom={(petId, roomTypeId) => {
                    if (!isFarmPetId(petId)) onMovePetToRoom(petId, roomTypeId);
                  }}
                  badgeOf={(petId) => {
                    const animal = farmAt(petId);
                    return animal && now >= eggReadyAt(animal, room.nests) ? <EggBadge itemId={animal.item.farmAnimal.eggId} /> : null;
                  }}
                />
                <RoomDoors doors={doors} type={type} cell={cell} onUse={(door) => onUseDoor(door.toRoomTypeId)} />
                {selectedPet && (
                  <RoomWalker
                    key={selectedPet.id}
                    pet={selectedPet}
                    type={type}
                    placements={livingPlacements}
                    cell={cell}
                    start={entryCell ?? { x: Math.floor(type.cols / 2), y: Math.floor(type.floorRows / 2) }}
                    doors={doors}
                    onUseDoor={onUseDoor}
                  />
                )}
              </>
            )}
            {editing && (
              <RoomDoors doors={shownDoors} type={type} cell={cell} editing draggingId={draggingDoor} onDragStart={startDoorDrag} />
            )}
          </RoomView>
        </div>
        {!editing && (
          <div className="house__bar">
            <button className="btn btn--sun btn--big" onClick={startEditing}>
              Decorate
            </button>
            <span className="muted">
              {room.placements.length
                ? `${room.placements.length} thing${room.placements.length === 1 ? '' : 's'} in here. Click them!`
                : 'Empty! Time to decorate.'}
            </span>
            <span className="muted">Walk your pet through a door, or drag another pet onto the floor plan, to move between rooms.</span>
            {atWork.length > 0 && (
              <span className="muted">
                {atWork.map((p) => p.name).join(' and ')} {atWork.length === 1 ? 'is' : 'are'} at work. Pick them up at the Job Office in town.
              </span>
            )}
          </div>
        )}
      </div>

      {eggAnimal && !editing && <EggMenu room={room} animal={eggAnimal} onClose={() => setEggAnimal(null)} />}

      {menu && !editing && (
        <ItemMenu
          placement={menu.placement}
          item={menu.item}
          x={menu.x}
          y={menu.y}
          pets={pets ?? []}
          pet={selectedPet}
          onSelectPet={setSelectedPetId}
          placements={saved.placements}
          toggled={toggled.has(spotKey(menu.placement))}
          onToggle={() => setToggled(spotKey(menu.placement))}
          send={send}
          onClose={() => setMenu(null)}
          roomId={room.id}
          crops={room.crops}
        />
      )}

      {!editing ? (
        <PetPanel
          pets={pets ?? []}
          selectedId={selectedPetId}
          placements={saved.placements}
          onSelect={(petId) => {
            setSelectedPetId(petId || null);
          }}
          send={send}
        />
      ) : (
        <div className="editor card">
          <div className="editor__row">
            <DecorPicker
              label="Wallpaper"
              value={draft.wallpaperId}
              options={decorOptions('wall')}
              available={available}
              onChange={(wallpaperId) => setDraft({ ...draft, wallpaperId })}
            />
            <DecorPicker
              label="Floor"
              value={draft.floorId}
              options={decorOptions('floor')}
              available={available}
              onChange={(floorId) => setDraft({ ...draft, floorId })}
            />
            <div className="editor__actions">
              <button className="btn btn--plain" onClick={cancel} disabled={save.isPending}>
                Cancel
              </button>
              <button className="btn btn--mint" onClick={commitSave} disabled={save.isPending || !dirty}>
                {save.isPending ? 'Saving...' : 'Save room'}
              </button>
            </div>
          </div>

          {selectedItem && (
            <div className="editor__selected">
              <strong>{selectedItem.name}</strong>
              <button className="btn btn--small btn--sky" onClick={turnSelected}>
                Turn (R)
              </button>
              <button className="btn btn--small btn--plain" onClick={removeSelected}>
                Put away
              </button>
            </div>
          )}

          <p className="editor__hint">
            {armed
              ? `Tap the room to place your ${catalog.item(armed)?.name}.`
              : 'Drag furniture in (or tap it, then tap a spot). Drag out to put away. Drag a door to slide it along its wall.'}
          </p>

          {trayFurniture.length === 0 ? (
            <p className="muted">You don't have any furniture yet. Visit the shop!</p>
          ) : (
            <div className="tray">
              {trayFurniture.map((item) => {
                const left = available(item.id);
                return (
                  <button
                    key={item.id}
                    className={`tray__item ${armed === item.id ? 'is-armed' : ''}`}
                    disabled={left <= 0}
                    onPointerDown={(e) => onTrayPointerDown(item.id, e)}
                    onClick={() => setArmed((a) => (a === item.id ? null : item.id))}
                    title={item.name}
                  >
                    <ItemIcon itemId={item.id} size={48} />
                    <span className="tray__name">{item.name}</span>
                    <span className="tray__count">{left > 0 ? `x${left}` : 'all placed'}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DecorPicker({
  label,
  value,
  options,
  available,
  onChange,
}: {
  label: string;
  value: string | null;
  options: DecorItem[];
  available: (id: string) => number;
  onChange: (id: string | null) => void;
}) {
  return (
    <label className="decor-picker">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Default</option>
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.id !== value && available(o.id) <= 0}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
