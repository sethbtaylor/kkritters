// Inside a place on the town street: a shop, the Ride Shop or the park. Your pet walks around
// (arrow keys, or tap where to go), and walking up to a shelf, a ride or a friend lets you
// use it. Buying still goes through the server like everywhere else.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type PointerEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import type { FurnitureItem, ParkPlayerDTO, PetDTO } from '@kk/shared';
import { queryKeys, useCatalogLookup, useGarage, useMe, useParkPlayers, usePets, type CatalogLookup } from '../api/hooks.ts';
import { Cashier, shelfItemsOf } from '../components/Cashier.tsx';
import { ChatPanel } from '../components/Chat.tsx';
import { RoomWalkers } from '../components/RoomWalkers.tsx';
import { PaintEasel } from '../components/PaintEasel.tsx';
import { useLeaveAreaOnClose, useLobbyChat } from '../lib/chat.ts';
import { usePaintStudio } from '../lib/painting.ts';
import { useManifest } from '../art/manifest.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { DeliveryStart } from '../components/DeliveryStart.tsx';
import { DoctorVisit } from '../components/DoctorVisit.tsx';
import { FriendsPanel, PlayerCard } from '../components/Friends.tsx';
import { GameCard } from '../components/GameCard.tsx';
import { GiftDesk } from '../components/Gifts.tsx';
import { TradeDesk } from '../components/Trades.tsx';
import { HomeListings } from '../components/HomeListings.tsx';
import { JobBoard } from '../components/JobBoard.tsx';
import { Mailbox } from '../components/Mailbox.tsx';
import { BackIcon, HeartIcon } from '../components/Icons.tsx';
import { Modal } from '../components/Modal.tsx';
import { RideCard } from '../components/RideCard.tsx';
import { ShopShelf } from '../components/ShopShelf.tsx';
import { ThemeShelf } from '../components/ThemeShelf.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { RoomView, type DraftPlacement } from '../house/RoomView.tsx';
import { useCellSize } from '../house/useCellSize.ts';
import { arriveAt, enterPlace, outsidePath, townMemory } from '../town/memory.ts';
import { cellKey, findPath, fixtureAsFurniture, placeById, type Cell, type Place, type Use } from '../town/places.ts';

/** Cells per second. */
const SPEED = 2.8;
/** Where a pet's feet are inside its cell (0 = back edge, 1 = front edge). */
const FEET = 0.75;

type ShelfUse = Extract<Use, { kind: 'shelf' }>;
type Act =
  | { kind: 'shelf'; use: ShelfUse }
  | { kind: 'theme'; themeId: string }
  | { kind: 'ride'; vehicleId: string }
  | { kind: 'go'; to: string }
  | { kind: 'talk'; line: string; tips: string[] }
  | { kind: 'doctor' }
  | { kind: 'mail' }
  | { kind: 'gifts' }
  | { kind: 'trades' }
  | { kind: 'realty' }
  | { kind: 'jobs' }
  | { kind: 'friends' }
  | { kind: 'easel' }
  | { kind: 'player'; playerId: string }
  | { kind: 'game'; gameId: string; title: string };

/** Somewhere to stand to use something. `label` is the button text ('' = nothing to press). */
interface Zone {
  id: string;
  label: string;
  cells: Set<string>;
  act: Act;
}

export function PlacePage() {
  const { placeId = '' } = useParams();
  const catalog = useCatalogLookup();
  const pets = usePets();
  const garage = useGarage();
  const players = useParkPlayers();
  const owned = garage.data?.vehicles;
  const rideIds = useMemo(
    () => (catalog?.vehicles ?? []).filter((v) => !v.retired || owned?.includes(v.id)).map((v) => v.id),
    [catalog, owned],
  );
  // Shop shifts are played at their shop's counter, not in the Arcade. Games with inTown: false
  // (built but not placed yet) don't get a cabinet.
  const minigames = useMemo(() => catalog?.minigames.filter((g) => g.kind !== 'kitchen' && g.inTown), [catalog]);
  const place = useMemo(() => placeById(placeId, rideIds.length, minigames), [placeId, rideIds.length, minigames]);

  if (!place) return <Navigate to="/world" replace />;
  // The park is out on the town map now. Old links (and games' "Back to the Park") land there.
  if (place.id === 'park') {
    if (!townMemory.motion && townMemory.petId) arriveAt('park', townMemory.petId);
    return <Navigate to="/world" replace />;
  }
  if (!catalog || pets.isLoading || garage.isLoading || (place.id === 'park' && players.isLoading)) return <Loading />;
  const error = pets.error ?? garage.error ?? (place.id === 'park' ? players.error : null);
  if (error) return <ErrorBox error={error} />;
  if (!pets.data?.length) return <Navigate to="/world" replace />;
  const pet = pets.data.find((p) => p.id === townMemory.petId) ?? pets.data[0]!;

  return (
    <PlaceScene
      key={place.id}
      place={place}
      pet={pet}
      catalog={catalog}
      rideIds={place.id === 'ride_shop' ? rideIds : NONE}
      friends={place.id === 'park' ? (players.data ?? NO_FRIENDS) : NO_FRIENDS}
      everyone={players.data ?? NO_FRIENDS}
    />
  );
}

const gameTitle = (gameId: string, catalog: CatalogLookup) =>
  gameId === 'wheel' ? 'Daily Spin' : (catalog.minigames.find((g) => g.id === gameId)?.name ?? 'Game');

const NONE: string[] = [];
const NO_FRIENDS: ParkPlayerDTO[] = [];

/** Where everything is, what you can't walk through, and where to stand to use things. */
function buildLayout(place: Place, rideIds: string[], friends: ParkPlayerDTO[], catalog: CatalogLookup) {
  const { cols, floorRows } = place.room;
  const blocked = new Set<string>();
  const block = (x: number, y: number, w: number, h: number) => {
    for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) blocked.add(cellKey(x + dx, y + dy));
  };
  for (const f of place.fixtures) if (f.placement === 'floor') block(f.x, f.y, f.w, f.h);
  if (place.keeper) block(place.keeper.x, place.keeper.y, 1, 1);

  const rides = rideIds.slice(0, place.slots.length).map((id, i) => ({ id, ...place.slots[i]! }));
  for (const r of rides) block(r.x, r.y, 3, 1);
  // More friends than spots: they share spots, a little to one side.
  const people = place.slots.length
    ? friends.map((player, i) => ({ player, ...place.slots[i % place.slots.length]!, nudge: Math.floor(i / place.slots.length) * 0.35 }))
    : [];
  for (const p of people) block(p.x, p.y, 1, 1);

  const standable = (cells: Cell[]) =>
    new Set(
      cells
        .filter((c) => c.x >= 0 && c.y >= 0 && c.x < cols && c.y < floorRows && !blocked.has(cellKey(c.x, c.y)))
        .map((c) => cellKey(c.x, c.y)),
    );
  const row = (x: number, y: number, w: number) => Array.from({ length: w }, (_, i) => ({ x: x + i, y }));
  // Stand in front of things, or behind them if they're against the front edge.
  const front = (x: number, y: number, w: number, h: number) => row(x, y + h < floorRows ? y + h : y - 1, w);

  const zones: Zone[] = [];
  for (const f of place.fixtures) {
    const use = f.use;
    if (!use) continue;
    const cells = f.placement === 'wall' ? row(f.x, 0, f.w) : front(f.x, f.y, f.w, f.h);
    const act: Act =
      use.kind === 'shelf'
        ? { kind: 'shelf', use }
        : use.kind === 'theme'
          ? { kind: 'theme', themeId: use.themeId }
          : use.kind === 'talk'
            ? { kind: 'talk', line: use.line, tips: use.tips ?? [] }
            : use.kind === 'doctor'
              ? { kind: 'doctor' }
              : use.kind === 'mail'
                ? { kind: 'mail' }
                : use.kind === 'gifts'
                ? { kind: 'gifts' }
                : use.kind === 'trades'
                ? { kind: 'trades' }
                : use.kind === 'realty'
                  ? { kind: 'realty' }
                  : use.kind === 'jobs'
                  ? { kind: 'jobs' }
                  : use.kind === 'friends'
                  ? { kind: 'friends' }
                  : use.kind === 'easel'
                  ? { kind: 'easel' }
                  : use.kind === 'game'
                  ? { kind: 'game', gameId: use.gameId, title: gameTitle(use.gameId, catalog) }
                  : { kind: 'go', to: use.kind === 'exit' ? outsidePath() : use.to };
    const label = use.kind === 'talk' ? `Talk to ${place.keeper?.name ?? 'the cashier'}` : use.label;
    zones.push({ id: f.id, label, cells: standable(cells), act });
  }
  for (const r of rides) {
    const name = catalog.vehicle(r.id)?.name ?? 'ride';
    zones.push({ id: `ride-${r.id}`, label: `Look at the ${name}`, cells: standable(front(r.x, r.y, 3, 1)), act: { kind: 'ride', vehicleId: r.id } });
  }
  for (const p of people) {
    const around: Cell[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) around.push({ x: p.x + dx, y: p.y + dy });
    zones.push({
      id: `friend-${p.player.id}`,
      label: `Say hi to ${p.player.displayName}`,
      cells: standable(around),
      act: { kind: 'player', playerId: p.player.id },
    });
  }
  return { blocked, zones, rides, people };
}

/** Back from a game or page you opened here: stand where you were. Otherwise, at the entrance. */
function startSpot(place: Place, blocked: Set<string>) {
  const spot = townMemory.placeSpot;
  const ok =
    spot?.placeId === place.id &&
    spot.x >= 0 &&
    spot.y >= 0 &&
    spot.x < place.room.cols &&
    spot.y < place.room.floorRows &&
    !blocked.has(cellKey(Math.floor(spot.x), Math.floor(spot.y)));
  return ok ? { cx: spot.x, cy: spot.y, facing: spot.facing } : { cx: place.entry.x, cy: place.entry.y, facing: 1 as 1 | -1 };
}

interface SceneProps {
  place: Place;
  pet: PetDTO;
  catalog: CatalogLookup;
  rideIds: string[];
  /** Players standing in the Park (only passed for the Park). */
  friends: ParkPlayerDTO[];
  /** Every other player, for the card that opens when you say hi to someone walking around. */
  everyone: ParkPlayerDTO[];
}

function PlaceScene({ place, pet, catalog, rideIds, friends, everyone }: SceneProps) {
  const navigate = useNavigate();
  const { data: manifest } = useManifest();
  const { room } = place;
  const { cols, floorRows, wallRows } = room;
  const { ref: wrapRef, cell } = useCellSize(cols, wallRows + floorRows);
  const roomRef = useRef<HTMLDivElement>(null);
  const petRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<HTMLSpanElement>(null);

  // ?giftTo=<friend id> / ?tradeWith=<friend id> (from the friend board) open the gift or
  // trading table with that friend picked.
  const [params] = useSearchParams();
  const giftTo = place.id === 'post_office' ? params.get('giftTo') : null;
  const tradeWith = place.id === 'post_office' ? params.get('tradeWith') : null;
  const [open, setOpen] = useState<Act | null>(giftTo ? { kind: 'gifts' } : tradeWith ? { kind: 'trades' } : null);
  const [near, setNear] = useState<Zone | null>(null);
  const [moving, setMoving] = useState(false);
  // The town connection: chat (its box is in the Park) and other players walking around here.
  const chat = useLobbyChat(true);
  useLeaveAreaOnClose(place.id);
  // So does the easel. It opens by itself when a round you're in starts.
  const studio = usePaintStudio(place.id === 'park');
  const paintPhase = studio.state?.joined ? studio.state.phase : null;
  const roundKey = paintPhase && paintPhase !== 'lobby' ? `${studio.state?.roundId}:${paintPhase}` : null;
  useEffect(() => {
    if (roundKey?.endsWith(':painting')) setOpen({ kind: 'easel' });
  }, [roundKey]);
  const meId = useMe().data?.id;
  const myBubble = meId ? chat.bubbles[meId] : undefined;

  // Players walking around the Park right now are drawn live, so their standing pet is hidden.
  // (Only re-renders when someone arrives or leaves, not on every step.)
  const liveKey = useSyncExternalStore(chat.walkers.subscribe, () => [...chat.walkers.get().keys()].sort().join(','));
  const liveIds = useMemo(() => new Set(liveKey ? liveKey.split(',') : []), [liveKey]);
  const standing = useMemo(() => friends.filter((f) => !liveIds.has(f.id)), [friends, liveIds]);
  const friendIds = useMemo(() => new Set(everyone.filter((f) => f.friend === 'friends').map((f) => f.id)), [everyone]);
  const layout = useMemo(() => buildLayout(place, rideIds, standing, catalog), [place, rideIds, standing, catalog]);
  // Someone new signed up and walked in: fetch the player list again so their card can open.
  const qc = useQueryClient();
  useEffect(() => {
    if ([...liveIds].some((id) => id !== meId && !everyone.some((f) => f.id === id))) void qc.invalidateQueries({ queryKey: queryKeys.park });
  }, [liveIds, everyone, meId, qc]);
  // Where we last told everyone our pet was. Reset on (re)connect so we're shown right away.
  const sent = useRef({ x: -1, y: -1, facing: 1 as 1 | -1, moving: false, at: 0 });
  useEffect(() => {
    if (chat.status === 'live') sent.current.at = 0;
  }, [chat.status]);
  const walkerZones = useRef(new Map<string, Zone>());

  const [start] = useState(() => startSpot(place, layout.blocked));
  const sim = useRef({ ...start, path: [] as Cell[], then: null as Zone | null });
  // Leaving for a game or another page: remember where you stood. (The street clears this, so
  // coming in through the door again starts at the entrance.)
  useEffect(() => {
    enterPlace(place.id, pet.id);
    return () => {
      const { cx, cy, facing } = sim.current;
      townMemory.placeSpot = { placeId: place.id, x: cx, y: cy, facing };
    };
  }, [place.id, pet.id]);
  const keys = useRef({ up: false, down: false, left: false, right: false });
  const live = useRef({ cell, open, near, moving, move: chat.move, meId });
  live.current = { ...live.current, cell, open, move: chat.move, meId };

  const isFree = (c: Cell) => c.x >= 0 && c.y >= 0 && c.x < cols && c.y < floorRows && !layout.blocked.has(cellKey(c.x, c.y));

  const run = (z: Zone) => {
    if (z.act.kind === 'go') navigate(z.act.to);
    else setOpen(z.act);
  };

  /** Walk to a cell (or the nearest one you can stand on), then optionally use something. */
  const walkTo = (target: Cell, then: Zone | null = null) => {
    const s = sim.current;
    const from = { x: Math.floor(s.cx), y: Math.floor(s.cy) };
    let goal: Cell | null = isFree(target) ? target : null;
    for (let r = 1; !goal && r < 4; r++) {
      for (let dx = -r; dx <= r && !goal; dx++) for (let dy = -r; dy <= r && !goal; dy++) {
        const c = { x: target.x + dx, y: target.y + dy };
        if (isFree(c)) goal = c;
      }
    }
    const path = goal && findPath(from, goal, isFree);
    if (!path) return;
    s.path = path;
    s.then = then;
    if (!path.length && then) {
      s.then = null;
      run(then);
    }
  };

  const goToZone = (z: Zone) => {
    const s = sim.current;
    const cells = [...z.cells].map((k) => {
      const [x, y] = k.split(':').map(Number);
      return { x: x!, y: y! };
    });
    const best = cells.sort((a, b) => Math.hypot(a.x + 0.5 - s.cx, a.y - s.cy) - Math.hypot(b.x + 0.5 - s.cx, b.y - s.cy))[0];
    if (best) walkTo(best, z);
  };

  const actions = useRef({ run, walkTo, goToZone });
  actions.current = { run, walkTo, goToZone };

  const walkers = chat.walkers;

  // Each frame: move, draw your pet, and notice what it's standing next to.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
    const free = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < cols && y < floorRows && !layout.blocked.has(cellKey(Math.floor(x), Math.floor(y)));
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = sim.current;
      const k = keys.current;
      const paused = !!live.current.open;
      const dx = paused ? 0 : (k.right ? 1 : 0) - (k.left ? 1 : 0);
      const dy = paused ? 0 : (k.down ? 1 : 0) - (k.up ? 1 : 0);
      let isMoving = false;
      if (dx || dy) {
        s.path = [];
        s.then = null;
        const step = (SPEED * dt) / Math.hypot(dx, dy);
        const nx = clamp(s.cx + dx * step, 0.3, cols - 0.3);
        if (free(nx, s.cy)) s.cx = nx;
        const ny = clamp(s.cy + dy * step, 0.45, floorRows - 0.08);
        if (free(s.cx, ny)) s.cy = ny;
        if (dx) s.facing = dx > 0 ? 1 : -1;
        isMoving = true;
      } else if (s.path.length && !paused) {
        const next = s.path[0]!;
        const tx = next.x + 0.5;
        const ty = next.y + FEET;
        const ddx = tx - s.cx;
        const ddy = ty - s.cy;
        const dist = Math.hypot(ddx, ddy);
        const step = SPEED * dt;
        if (dist <= step) {
          s.cx = tx;
          s.cy = ty;
          s.path.shift();
        } else {
          s.cx += (ddx / dist) * step;
          s.cy += (ddy / dist) * step;
        }
        if (Math.abs(ddx) > 0.05) s.facing = ddx > 0 ? 1 : -1;
        isMoving = true;
        if (!s.path.length && s.then) {
          const z = s.then;
          s.then = null;
          actions.current.run(z);
        }
      }

      const c = live.current.cell;
      const size = Math.round(c * 1.7);
      const el = petRef.current;
      if (el) {
        el.style.left = `${s.cx * c - size / 2}px`;
        el.style.top = `${(wallRows + s.cy) * c - size * 0.965}px`;
        el.style.zIndex = String(10 + (Math.floor(s.cy) + 1) * 2 + 1);
      }
      if (flipRef.current) flipRef.current.style.transform = s.facing < 0 ? 'scaleX(-1)' : '';

      // Tell everyone here where we are: often while walking, once when we stop,
      // and every couple of seconds anyway (so a missed message fixes itself).
      {
        const p = sent.current;
        const changed = Math.abs(p.x - s.cx) > 0.01 || Math.abs(p.y - s.cy) > 0.01;
        if ((isMoving && changed && now - p.at >= 100) || isMoving !== p.moving || s.facing !== p.facing || now - p.at >= 2000) {
          live.current.move({ area: place.id, petId: pet.id, x: s.cx, y: s.cy, facing: s.facing, moving: isMoving });
          Object.assign(p, { x: s.cx, y: s.cy, facing: s.facing, moving: isMoving, at: now });
        }
      }

      const here = cellKey(Math.floor(s.cx), Math.floor(s.cy));
      let zone = layout.zones.find((z) => z.cells.has(here)) ?? null;
      // Standing next to someone who's walking around: say hi.
      if (!zone) {
        for (const w of walkers.get().values()) {
          if (w.userId === live.current.meId || Math.hypot(w.x - s.cx, w.y - s.cy) > 1.2) continue;
          let z = walkerZones.current.get(w.userId);
          if (!z || z.label !== `Say hi to ${w.displayName}`) {
            z = { id: `walker-${w.userId}`, label: `Say hi to ${w.displayName}`, cells: new Set(), act: { kind: 'player', playerId: w.userId } };
            walkerZones.current.set(w.userId, z);
          }
          zone = z;
          break;
        }
      }
      if (zone?.id !== live.current.near?.id) {
        live.current.near = zone;
        setNear(zone);
      }
      if (isMoving !== live.current.moving) {
        live.current.moving = isMoving;
        setMoving(isMoving);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [layout, cols, floorRows, wallRows, walkers, pet.id, place.id]);

  usePlaceKeys(keys, () => {
    const z = live.current.near;
    if (z?.label && !live.current.open) actions.current.run(z);
  });

  const furniture = useMemo(() => {
    const map = new Map<string, FurnitureItem>();
    for (const f of place.fixtures) {
      const use = f.use;
      const name =
        use?.kind === 'shelf'
          ? use.title
          : use?.kind === 'theme'
            ? (catalog.themes.find((t) => t.id === use.themeId)?.name ?? '')
            : use?.kind === 'game'
              ? gameTitle(use.gameId, catalog)
              : (catalog.item(f.art)?.name ?? '');
      map.set(f.id, fixtureAsFurniture(f, name));
    }
    return map;
  }, [place, catalog]);
  const artById = useMemo(() => new Map(place.fixtures.map((f) => [f.id, f.art])), [place]);
  const artOf = (id: string) => {
    const art = artById.get(id);
    return art ? (manifest?.ui[art]?.src ?? manifest?.items[art]?.src) : undefined;
  };
  const placements: DraftPlacement[] = useMemo(
    () => place.fixtures.map((f) => ({ key: f.id, itemId: f.id, x: f.x, y: f.y, rotation: f.flip ? 180 : 0 })),
    [place],
  );

  /** Tapping the floor (or a rug, or a decoration) walks there. */
  const walkToPointer = (e: PointerEvent) => {
    const rect = roomRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.floor((e.clientX - rect.left) / cell);
    const y = Math.max(0, Math.floor((e.clientY - rect.top) / cell - wallRows));
    actions.current.walkTo({ x, y });
  };

  const colorOf = (speciesId: string) => catalog.speciesById(speciesId)?.colorIds?.[0] ?? catalog.colors[0]!.id;
  const petSize = Math.round(cell * 1.7);
  const npcSize = Math.round(cell * 1.6);
  const feetTop = (y: number, size: number) => (wallRows + y + FEET) * cell - size * 0.965;
  const zOf = (y: number) => 10 + (y + 1) * 2 + 1;
  const talk = near?.act.kind === 'talk' ? near.act.line : null;
  const zoneById = (id: string) => layout.zones.find((z) => z.id === id);
  const hint =
    place.id === 'ride_shop'
      ? 'Walk up to a ride to take a look.'
      : place.id === 'park'
        ? layout.people.length || liveIds.size
          ? 'Walk up to someone to say hi, or check the friend board.'
          : 'Nobody else is here yet. Invite a friend!'
        : place.id === 'doctor'
          ? 'Walk up to the exam table to see the doctor.'
          : place.id === 'post_office'
            ? 'Walk up to the counter for mail, the gift table to send a present, or the trading table to swap with a friend.'
            : place.id === 'arcade'
              ? 'Walk up to a machine to play.'
              : place.id === 'adoption'
                ? 'Walk up to the desk to adopt a pet.'
                : place.id === 'real_estate'
                  ? 'Walk up to the desk to see homes for sale.'
                  : `Walk up to a shelf, or talk to ${place.keeper?.name ?? 'the cashier'} at the counter to see everything.`;
  // Looked up live, so the card updates after Add friend.
  const openPlayer = open?.kind === 'player' ? everyone.find((f) => f.id === open.playerId) : undefined;
  const openTheme = open?.kind === 'theme' ? catalog.themes.find((t) => t.id === open.themeId) : undefined;
  const shelfItems = (use: ShelfUse) => shelfItemsOf(catalog, use);

  return (
    <div className="place">
      <Link to={outsidePath()} className="back-link">
        <BackIcon size={18} /> Back outside
      </Link>
      <section className="page-head">
        <h1>{place.name}</h1>
        <p>{place.blurb}</p>
      </section>

      <div className="room-wrap place__room" ref={wrapRef}>
        <RoomView
          ref={roomRef}
          type={room}
          wallpaperId={null}
          floorId={null}
          placements={placements}
          cell={cell}
          furnitureOf={(id) => furniture.get(id)}
          artOf={artOf}
          onItemClick={(p, _item, e) => {
            const z = zoneById(p.itemId);
            if (z) actions.current.goToZone(z);
            else walkToPointer(e);
          }}
          onBackgroundPointerDown={walkToPointer}
        >
          {place.keeper && (
            <div
              className="place__npc"
              style={{ left: (place.keeper.x + 0.5) * cell - npcSize / 2, top: feetTop(place.keeper.y, npcSize), zIndex: zOf(place.keeper.y) }}
            >
              {talk && <span className="place__bubble">{talk}</span>}
              <PetAvatar speciesId={place.keeper.speciesId} colorId={colorOf(place.keeper.speciesId)} pose="idle" size={npcSize} />
            </div>
          )}

          {layout.rides.map((r) => {
            const w = cell * 3;
            return (
              <button
                key={r.id}
                className="place__ride"
                style={{ left: r.x * cell, top: (wallRows + r.y + 1) * cell - (w * 2) / 3, zIndex: 10 + (r.y + 1) * 2 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  const z = zoneById(`ride-${r.id}`);
                  if (z) actions.current.goToZone(z);
                }}
                aria-label={catalog.vehicle(r.id)?.name}
              >
                <RideAvatar vehicleId={r.id} width={w} />
              </button>
            );
          })}

          {layout.people.map((p) => (
            <button
              key={p.player.id}
              className="place__npc place__friend"
              style={{ left: (p.x + 0.5 + p.nudge) * cell - npcSize / 2, top: feetTop(p.y, npcSize), zIndex: zOf(p.y) }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                const z = zoneById(`friend-${p.player.id}`);
                if (z) actions.current.goToZone(z);
              }}
            >
              {chat.bubbles[p.player.id] && <span className="place__bubble place__bubble--chat">{chat.bubbles[p.player.id]}</span>}
              <span className="town__name">
                {p.player.friend === 'friends' && <HeartIcon size={13} />}
                {p.player.displayName}
              </span>
              {p.player.pet && (
                <PetAvatar speciesId={p.player.pet.speciesId} colorId={p.player.pet.colorId} outfit={p.player.pet.outfit} pose="idle" size={npcSize} />
              )}
            </button>
          ))}

          <RoomWalkers
            store={chat.walkers}
            meId={meId}
            cell={cell}
            wallRows={wallRows}
            bubbles={chat.bubbles}
            friendIds={friendIds}
            onPick={(playerId) => setOpen({ kind: 'player', playerId })}
          />

          <div className="place__me" ref={petRef} style={{ width: petSize, height: petSize }}>
            {myBubble && <span className="place__bubble place__bubble--chat">{myBubble}</span>}
            <span className="place__flip" ref={flipRef}>
              <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose={moving ? 'walk' : 'idle'} sick={pet.sick} size={petSize} />
            </span>
          </div>
        </RoomView>
      </div>

      <div className="place__bar" aria-live="polite">
        {near?.label ? (
          <button className="btn btn--sun btn--big" onClick={() => run(near)}>
            {near.label}
          </button>
        ) : (
          <span className="town__hint">{hint}</span>
        )}
      </div>
      <p className="muted town__keys">Arrow keys to walk (or tap where to go), Space to use what you're next to.</p>

      {roundKey && open?.kind !== 'easel' && (
        <div className="place__bar">
          <button className="btn btn--sun" onClick={() => setOpen({ kind: 'easel' })}>
            {paintPhase === 'painting' ? 'Back to your painting!' : paintPhase === 'voting' ? 'Time to vote!' : 'See who won the painting round'}
          </button>
        </div>
      )}
      {place.id === 'park' && <ChatPanel chat={chat} meId={meId} />}

      {open?.kind === 'shelf' && (
        <Modal wide title={open.use.title} onClose={() => setOpen(null)}>
          <ShopShelf items={shelfItems(open.use)} />
        </Modal>
      )}
      {open?.kind === 'talk' && (
        <Modal wide title={`Talk to ${place.keeper?.name ?? 'the cashier'}`} onClose={() => setOpen(null)}>
          <Cashier place={place} line={open.line} tips={open.tips} rideIds={rideIds} petId={pet.id} />
        </Modal>
      )}
      {openTheme && (
        <Modal wide title={openTheme.name} onClose={() => setOpen(null)}>
          <ThemeShelf pack={openTheme} />
        </Modal>
      )}
      {open?.kind === 'doctor' && (
        <Modal title="See the doctor" onClose={() => setOpen(null)}>
          <DoctorVisit />
        </Modal>
      )}
      {open?.kind === 'mail' && (
        <Modal wide title="Your mailbox" onClose={() => setOpen(null)}>
          <Mailbox />
        </Modal>
      )}
      {open?.kind === 'gifts' && (
        <Modal wide title="Gift table" onClose={() => setOpen(null)}>
          <GiftDesk initialTo={giftTo} />
        </Modal>
      )}
      {open?.kind === 'trades' && (
        <Modal wide title="Trading table" onClose={() => setOpen(null)}>
          <TradeDesk initialWith={tradeWith} />
        </Modal>
      )}
      {open?.kind === 'realty' && (
        <Modal wide title="Homes for sale" onClose={() => setOpen(null)}>
          <HomeListings />
        </Modal>
      )}
      {open?.kind === 'jobs' && (
        <Modal wide title="Job board" onClose={() => setOpen(null)}>
          <JobBoard />
        </Modal>
      )}
      {open?.kind === 'friends' && (
        <Modal title="Friend board" onClose={() => setOpen(null)}>
          <FriendsPanel />
        </Modal>
      )}
      {open?.kind === 'easel' && (
        <Modal wide title="The easel" onClose={() => setOpen(null)}>
          <PaintEasel studio={studio} meId={meId} />
        </Modal>
      )}
      {openPlayer && (
        <Modal title={openPlayer.displayName} onClose={() => setOpen(null)}>
          <PlayerCard player={openPlayer} />
        </Modal>
      )}
      {open?.kind === 'game' && open.gameId === 'pizza_delivery' && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <DeliveryStart />
        </Modal>
      )}
      {open?.kind === 'game' && open.gameId !== 'pizza_delivery' && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <GameCard gameId={open.gameId} />
        </Modal>
      )}
      {open?.kind === 'ride' && (
        <Modal title={catalog.vehicle(open.vehicleId)?.name ?? 'Ride'} onClose={() => setOpen(null)}>
          <RideCard vehicleId={open.vehicleId} petId={pet.id} />
        </Modal>
      )}
    </div>
  );
}

/** Arrow keys / WASD to walk; Space or Enter to use what you're next to. */
function usePlaceKeys(keys: MutableRefObject<{ up: boolean; down: boolean; left: boolean; right: boolean }>, use: () => void) {
  const onUse = useRef(use);
  onUse.current = use;
  useEffect(() => {
    const dirs: Record<string, keyof typeof keys.current> = {
      ArrowUp: 'up', w: 'up', W: 'up',
      ArrowDown: 'down', s: 'down', S: 'down',
      ArrowLeft: 'left', a: 'left', A: 'left',
      ArrowRight: 'right', d: 'right', D: 'right',
    };
    const skip = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return true;
      return !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], .modal');
    };
    const down = (e: KeyboardEvent) => {
      if (skip(e)) return;
      const dir = dirs[e.key];
      if (dir) {
        keys.current[dir] = true;
        e.preventDefault();
      } else if ((e.key === ' ' || e.key === 'Enter') && !(e.target as HTMLElement | null)?.closest?.('button, a')) {
        e.preventDefault();
        if (!e.repeat) onUse.current();
      }
    };
    const up = (e: KeyboardEvent) => {
      const dir = dirs[e.key];
      if (dir) keys.current[dir] = false;
    };
    const release = () => {
      keys.current = { up: false, down: false, left: false, right: false };
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      release();
    };
  }, [keys]);
}
