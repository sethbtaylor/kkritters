// The new big world map (a test page at /world for now; friends still use the grid town at
// /town). Your pet walks (or drives) around a huge drawn map: arrow keys or WASD (Shift to run),
// or tap where to go. Walk up to a door to go in. Other players walk around live, everyone's
// home stands on a lot in Maple Hollow, and Pizza Delivery and the Ferris wheel happen right here.
// Only what's near the camera is drawn, back to front so you can walk behind things.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { WORLD_AREA, type FinishGameResponse, type PetDTO, type TownWalkerDTO } from '@kk/shared';
import { ApiError } from '../api/client.ts';
import { useCatalogLookup, useChallenges, useFinishGame, useGarage, useMe, useNeighborhood, useParkPlayers, usePets, type CatalogLookup } from '../api/hooks.ts';
import { useManifest, type SpriteManifest } from '../art/manifest.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BagContents } from '../components/BagContents.tsx';
import { ChallengesContents } from '../components/ChallengesContents.tsx';
import { ChatPanel } from '../components/Chat.tsx';
import { FarmChooser } from '../components/FarmChooser.tsx';
import { PaintEasel } from '../components/PaintEasel.tsx';
import { usePaintStudio } from '../lib/painting.ts';
import { FriendsPanel, PlayerCard } from '../components/Friends.tsx';
import { BagIcon, HomeIcon, TownIcon, TrophyIcon } from '../components/Icons.tsx';
import { Modal } from '../components/Modal.tsx';
import { useToast } from '../components/Toast.tsx';
import { Coins, ErrorBox, Loading } from '../components/ui.tsx';
import { useLeaveAreaOnClose, useLobbyChat } from '../lib/chat.ts';
import { DELIVERY_SPEED_MULT, DELIVERY_TARGETS, useDeliveryMode, type DeliveryTopping } from '../town/delivery.ts';
import { bottomSeat, FERRIS, ferrisAngle } from '../town/map.ts';
import { leftPlaces, townMemory } from '../town/memory.ts';
import { NPCS } from '../town/npcs.ts';
import { placeById } from '../town/places.ts';
import { makeArtCache, type ArtCache, type PetLook } from '../world/petArt.ts';
import { actionOf, nearDoor, PET_HALF_WIDTH, PLACES, prepareWorld, solidDepth, spriteUrl, useWorldData, WORLD_BASE, type PreparedWorld, type WorldAction, type WorldObject } from '../world/world.ts';

const WALK_SPEED = 300; // world px per second
const RUN_FACTOR = 1.3;
/** A ride's vehicles.json `speed` times this is how much faster than walking it goes. */
const RIDE_FACTOR = 0.65;
const PET_SIZE = 78;
const NPC_SIZE = 72;
const RIDE_W = 190;
const RIDE_H = (RIDE_W * 2) / 3;
/** How close you have to be to your ride to hop in. */
const RIDE_REACH = 120;
/** How high a flying ride hovers, in px (sent to others as alt 0..1.4 like the town map's cells). */
const HOVER_PX = 70;
const HOVER_ALT = 1.4;
/** The view is at most this much of the world (the map's own rule is 1920 x 1080). */
const VIEW_W = 1600;
const VIEW_H = 900;
const TOWN_SQUARE = { x: 6144, y: 3950 };
const TALK_SECONDS = 4.5;
const LOT_MAX_W = 270;
const BIG_LOT_MAX_W = 560;
/** Homes that fill two lots on the map. */
const BIG_HOMES = new Set(['ranch']);
const CRITTER_SIZE = 70;
/** How long a sea pet's dive down to its Coral Reef Home takes. */
const DIVE_SECONDS = 0.9;

export function WorldPage() {
  const world = useWorldData();
  const pets = usePets();
  const catalog = useCatalogLookup();
  const { data: manifest } = useManifest();
  const prepared = useMemo(() => (world.data ? prepareWorld(world.data) : null), [world.data]);

  if (world.error) return <ErrorBox error={world.error} />;
  if (!prepared || !pets.data || !catalog || !manifest) return <Loading label="Unrolling the map..." />;
  if (!pets.data.length) {
    return (
      <div className="card empty empty--big">
        <h2>Adopt a pet to explore the world!</h2>
        <Link to="/adopt" className="btn btn--sun">
          Adopt a pet
        </Link>
      </div>
    );
  }
  return <WorldScene world={prepared} pets={pets.data} catalog={catalog} manifest={manifest} />;
}

interface Near {
  key: string;
  label: string;
  /** Pressing the button / Space does this. Missing for "coming soon" notes. */
  act?: () => void;
}

interface NpcSpot {
  id: string;
  name: string;
  speciesId: string;
  lines: string[];
  x: number;
  y: number;
}

/** A home lot in Maple Hollow, and who lives there. */
interface Lot {
  x: number;
  y: number;
  owner: { userId: string; name: string; me: boolean } | null;
  /** Sprite-manifest ui key of the house picture, or null for a for-sale sign. */
  art: string | null;
  w: number;
  /** The owner lives in the Coral Reef Home, under the sea at Shell Bay. */
  sea?: boolean;
}

interface Props {
  world: PreparedWorld;
  pets: PetDTO[];
  catalog: CatalogLookup;
  manifest: SpriteManifest;
}

function WorldScene({ world, pets, catalog, manifest }: Props) {
  const navigate = useNavigate();
  const toast = useToast();
  const art = useMemo(() => makeArtCache(manifest, catalog), [manifest, catalog]);
  const meId = useMe().data?.id;
  const [petId, setPetId] = useState(() => pets.find((p) => p.id === townMemory.petId)?.id ?? pets[0]!.id);
  const pet = pets.find((p) => p.id === petId) ?? pets[0]!;
  const rideId = useGarage().data?.activeVehicle ?? null;
  const ride = rideId ? catalog.vehicle(rideId) : undefined;
  const neighbors = useNeighborhood().data;
  const players = useParkPlayers();
  const playersRef = useRef(players);
  playersRef.current = players;
  const chat = useLobbyChat(true);
  useLeaveAreaOnClose(WORLD_AREA);
  const challengesLeft = useChallenges().data?.challenges.filter((c) => !c.done).length ?? 0;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const viewRef = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState<Near | null>(null);
  const [ui, setUi] = useState({ driving: false, nearRide: false, canLand: true, riding: false });
  const [zone, setZone] = useState<{ name: string; at: number } | null>(null);
  const [open, setOpen] = useState<'bag' | 'challenges' | 'friends' | 'farms' | 'easel' | null>(null);
  // The park easel: a live painting round with everyone at it (same as the old town's easel).
  const studio = usePaintStudio(true);
  const paintPhase = studio.state?.joined ? studio.state.phase : null;
  const roundKey = paintPhase && paintPhase !== 'lobby' ? `${studio.state?.roundId}:${paintPhase}` : null;
  useEffect(() => {
    if (roundKey?.endsWith(':painting')) setOpen('easel');
  }, [roundKey]);
  const [cardFor, setCardFor] = useState<string | null>(null);
  const cardPlayer = cardFor ? players.data?.find((p) => p.id === cardFor) : undefined;
  const actions = useRef({ teleport: (_x: number, _y: number) => {}, toggleRide: () => {}, getOff: () => {} });
  const modalOpen = useRef(false);
  modalOpen.current = open !== null || cardFor !== null;

  // ---- homes on the lots: lot N is the Nth player to sign up, so a home never moves ----
  const lots = useMemo<Lot[]>(
    () =>
    {
      // A ranch is a big property: it takes two lots side by side (if the next lot is in another
      // row, it moves along and that lot stays for sale).
      const spots = world.lots;
      const out: Lot[] = [];
      let li = 0;
      const sideBySide = (i: number) => {
        const a = spots[i];
        const b = spots[i + 1];
        return !!a && !!b && Math.abs(a.y - b.y) < 60 && b.x > a.x && b.x - a.x < 420;
      };
      for (const n of neighbors ?? []) {
        const home = catalog.home(n.homeId);
        const big = BIG_HOMES.has(n.homeId);
        if (big) while (li < spots.length && !sideBySide(li)) out.push({ ...spots[li++]!, owner: null, art: null, w: 124 });
        if (li >= spots.length) break;
        const owner = { userId: n.userId, name: n.displayName, me: n.userId === meId };
        if (home?.underwater) {
          out.push({ ...spots[li++]!, owner, art: null, w: 124, sea: true });
          continue;
        }
        const art = home?.art ?? 'town-apartment';
        if (big) {
          const a = spots[li]!;
          const b = spots[li + 1]!;
          out.push({ x: (a.x + b.x) / 2, y: Math.max(a.y, b.y), owner, art, w: Math.min(BIG_LOT_MAX_W, b.x - a.x + 250) });
          li += 2;
        } else out.push({ ...spots[li++]!, owner, art, w: Math.min(LOT_MAX_W, (home?.streetWidth ?? 300) * 0.75) });
      }
      while (li < spots.length) out.push({ ...spots[li++]!, owner: null, art: null, w: 124 });
      return out;
    },
    [world, neighbors, catalog, meId],
  );
  const myLot = lots.find((l) => l.owner?.me);
  useEffect(() => {
    world.setHomeFootprints(
      lots
        .filter((l) => l.art)
        .map((l) => ({ x1: l.x - l.w * 0.46 - PET_HALF_WIDTH, x2: l.x + l.w * 0.46 + PET_HALF_WIDTH, y1: l.y - solidDepth(l.w * 0.92), y2: l.y - 2 })),
    );
  }, [world, lots]);

  // ---- Pizza Delivery: the shop's bike starts a round, and it's ridden here ----
  const deliveryToppings = useMemo<DeliveryTopping[]>(() => {
    const shift = catalog.minigame('pizza_shift');
    const step = shift?.kind === 'kitchen' ? shift.steps.find((s) => s.id === 'toppings') : undefined;
    return step?.options.map((o) => ({ id: o.id, name: o.name, color: o.color })) ?? [];
  }, [catalog]);
  const deliveryGame = catalog.minigame('pizza_delivery');
  const [deliveryResult, setDeliveryResult] = useState<FinishGameResponse | null>(null);
  const [deliveryNote, setDeliveryNote] = useState<string | undefined>(undefined);
  const finishDelivery = useFinishGame('pizza_delivery');
  const delivery = useDeliveryMode({
    doorIdAt: world.placeDoorAt,
    toppings: deliveryToppings,
    roundSeconds: deliveryGame?.kind === 'delivery' ? (deliveryGame.roundSeconds ?? 90) : 90,
    onFinish: (sessionId, score) =>
      finishDelivery.mutate(
        { sessionId, score },
        {
          onSuccess: (result) => setDeliveryResult(result),
          onError: (err) => {
            const note = err instanceof ApiError && err.status === 400 ? err.message : undefined;
            if (!note) toast(err.message, 'error');
            setDeliveryNote(note ?? 'That run did not count.');
          },
        },
      ),
  });

  const npcs = useMemo<NpcSpot[]>(
    () =>
      world.data.objects
        .filter((o) => o.id.startsWith('npc:'))
        .flatMap((o) => {
          const npc = NPCS.find((n) => n.name === o.name);
          return npc ? [{ id: npc.id, name: npc.name, speciesId: npc.speciesId, lines: npc.lines, x: o.x, y: o.y }] : [];
        }),
    [world],
  );

  // Everything the per-frame loop reads that can change while it runs.
  const liveNow = {
    pet,
    look: { speciesId: pet.speciesId, colorId: pet.colorId, outfit: pet.outfit } as PetLook,
    rideId,
    rideSpeed: WALK_SPEED * (ride?.speed ?? 3) * RIDE_FACTOR,
    flies: !!ride?.flies,
    lots,
    marine: !!catalog.speciesById(pet.speciesId)?.marine,
    homeUnderwater: !!myLot?.sea,
    bubbles: chat.bubbles,
    move: chat.move,
    delivery,
    chatLive: chat.status === 'live',
  };
  const live = useRef(liveNow);
  live.current = liveNow;

  // The building you just came out of (read before leftPlaces() clears it), to stand outside it.
  const [cameFromPlace] = useState(() => townMemory.lastPlaceId);
  useEffect(() => {
    leftPlaces();
  }, []);
  useEffect(() => {
    townMemory.petId = pet.id;
  }, [pet.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d')!;
    const { data } = world;

    // ---- pictures, loaded the first time they're needed ----
    const images = new Map<string, HTMLImageElement | null>();
    const img = (url: string) => {
      let im = images.get(url);
      if (im === undefined) {
        const el = new Image();
        el.decoding = 'async';
        el.src = url;
        images.set(url, null);
        el.onload = () => images.set(url, el);
        im = null;
      }
      return im;
    };
    const henColors = catalog.speciesById('puffhen')?.colorIds ?? [catalog.colors[0]!.id];
    const critterLooks = henColors.map((colorId): PetLook => ({ speciesId: 'puffhen', colorId }));
    const critterLook = (i: number) => critterLooks[i % critterLooks.length]!;
    const npcLooks = new Map<string, PetLook>();
    const npcLook = (speciesId: string) => {
      let look = npcLooks.get(speciesId);
      if (!look) {
        look = { speciesId, colorId: catalog.speciesById(speciesId)?.colorIds?.[0] ?? catalog.colors[0]!.id };
        npcLooks.set(speciesId, look);
      }
      return look;
    };

    // ---- where you (and your ride) are ----
    const saved = townMemory.world;
    // Coming out of a building after a reload (nothing saved): stand outside that building.
    const placeId = cameFromPlace;
    const cameFrom = !saved && placeId ? world.data.objects.find((o) => PLACES[o.id] === placeId) : undefined;
    const start =
      saved && (world.walkable(saved.x, saved.y) || (live.current.marine && world.inSea(saved.x, saved.y)))
        ? { x: saved.x, y: saved.y }
        : cameFrom
          ? findWalkable(world, cameFrom.x, cameFrom.y + 70)
          : findWalkable(world, TOWN_SQUARE.x, TOWN_SQUARE.y);
    const me = { ...start, facing: 1 as 1 | -1, moving: false, t: 0 };
    /** Land, or the sea for a sea pet. */
    const canStand = (x: number, y: number) => world.walkable(x, y) || (live.current.marine && world.inSea(x, y));
    const car = { x: 0, y: 0, facing: 1 as 1 | -1, vx: 0, vy: 0, alt: 0, driving: false, vehicleId: null as string | null };
    const parkBeside = () => {
      const spot = findWalkable(world, me.x + 110, me.y);
      Object.assign(car, { x: spot.x, y: spot.y, vx: 0, vy: 0, alt: 0, driving: false });
    };
    const placeRide = () => {
      const id = live.current.rideId;
      car.vehicleId = id;
      if (!id) {
        car.driving = false;
        return;
      }
      const s = townMemory.world;
      if (s?.ride && s.ride.vehicleId === id) {
        Object.assign(car, { x: s.ride.x, y: s.ride.y, vx: 0, vy: 0, driving: !!s.driving });
        if (car.driving) {
          car.alt = live.current.flies ? HOVER_PX : 0;
          me.x = car.x;
          me.y = car.y;
        }
      } else parkBeside();
    };
    placeRide();

    let target: { x: number; y: number; then?: () => void } | null = null;
    let wheel: { seat: number; until: number } | null = null;
    /** A sea pet diving down to its Coral Reef Home (when it started). */
    let dive: { at: number; gone: boolean } | null = null;
    const keys = { up: false, down: false, left: false, right: false, run: false };
    const talk = new Map<string, { line: string; until: number }>();
    let nearKey = '';
    let uiKey = '';
    let zoneName = '';
    let cssW = 800;
    let cssH = 500;
    let zoom = 1;
    let camX = 0;
    let camY = 0;
    let clock = 0;
    const sent = { x: -1, y: -1, facing: 1, moving: false, ride: null as string | null, alt: 0, seat: null as number | null, at: 0, live: false };
    /** Other players, drawn gliding toward where they last said they were. */
    const shown = new Map<string, { x: number; y: number; alt: number }>();
    /** Where each other player was drawn this frame, for tapping them. */
    let drawnWalkers: { userId: string; x1: number; y1: number; x2: number; y2: number }[] = [];

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      cssW = Math.max(200, r.width);
      cssH = Math.max(200, r.height);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      zoom = Math.max(cssW / VIEW_W, cssH / VIEW_H);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const remember = () => {
      townMemory.world = {
        x: me.x,
        y: me.y,
        ride: car.vehicleId ? { x: car.x, y: car.y, vehicleId: car.vehicleId } : undefined,
        driving: car.driving,
      };
    };

    /** Going through a door while driving parks the ride right there. */
    const park = () => {
      if (!car.driving) return;
      car.driving = false;
      car.vx = car.vy = 0;
      car.alt = 0;
      me.x = car.x;
      me.y = car.y;
    };
    const leaveTo = (to: string) => {
      park();
      remember();
      navigate(to);
    };

    // ---- what's near, and what using it does ----
    const doAction = (a: WorldAction) => {
      if (a.kind === 'soon') return;
      if (a.kind === 'place') leaveTo(`/town/${a.placeId}`);
      else if (a.kind === 'link') leaveTo(a.to);
      else if (a.kind === 'friends') setOpen('friends');
      else if (a.kind === 'easel') setOpen('easel');
      else if (a.kind === 'farms') {
        remember();
        setOpen('farms');
      }
      else if (a.kind === 'wheel' && world.ferris) {
        park();
        const now = Date.now();
        wheel = { seat: bottomSeat(now), until: now + FERRIS.turnMs };
        target = null;
      }
    };
    const actionLabel = (a: WorldAction) => {
      if (a.kind === 'place') return `Go inside ${placeById(a.placeId, 0)?.name ?? 'the building'}`;
      if (a.kind === 'link') return a.label;
      if (a.kind === 'friends') return 'Look at the friend board';
      if (a.kind === 'farms') return 'Go into the farm fields';
      if (a.kind === 'easel') return 'Paint at the park easel';
      if (a.kind === 'wheel') return 'Ride the Ferris wheel';
      return a.text;
    };
    const interactive = data.objects
      .map((o) => ({ o, a: actionOf(o), s: data.sprites[o.id] }))
      .filter((e): e is { o: WorldObject; a: WorldAction; s: NonNullable<typeof e.s> } => !!e.a && !!e.s);
    const npcNear = (n: NpcSpot) => (n.x - me.x) ** 2 + (n.y - me.y) ** 2 < 95 * 95;
    const lotAction = (l: Lot): Near => {
      const key = `lot@${l.x},${l.y}`;
      if (!l.owner) return { key, label: 'An empty lot, waiting for a new neighbor!' };
      if (l.owner.me && l.sea) return { key, label: 'Your Coral Reef Home is under the sea at Shell Bay. Go inside', act: () => leaveTo('/house') };
      if (l.owner.me) return { key, label: 'Go inside your home', act: () => leaveTo('/house') };
      const owner = l.owner;
      return { key, label: `Visit ${owner.name}'s home`, act: () => leaveTo(`/park/${owner.userId}`) };
    };

    const sayHi = (n: NpcSpot) => {
      talk.set(n.id, { line: n.lines[Math.floor(Math.random() * n.lines.length)]!, until: clock + TALK_SECONDS });
    };

    const swimming = () => live.current.marine && !car.driving && !wheel && world.inSea(me.x, me.y);
    const startDive = () => {
      if (dive || !swimming()) return;
      dive = { at: clock, gone: false };
      target = null;
    };
    const findNear = (): Near | null => {
      if (wheel) return { key: 'wheel', label: 'Hop off the Ferris wheel', act: () => getOff() };
      if (dive) return null;
      if (swimming()) {
        return live.current.homeUnderwater
          ? { key: 'dive', label: 'Dive down to your Coral Reef Home', act: startDive }
          : { key: 'dive-no', label: 'Splish splash! Move into the Coral Reef Home (Real Estate Office) to dive down to it.' };
      }
      if (!car.driving) for (const n of npcs) if (npcNear(n)) return { key: `npc:${n.id}`, label: `Talk to ${n.name}`, act: () => sayHi(n) };
      if (car.driving && car.alt > 4) return null; // flying: land first
      for (const l of live.current.lots) if (nearDoor(l, Math.max(l.w, 124), me.x, me.y)) return lotAction(l);
      for (const { o, a, s } of interactive) {
        if (!nearDoor(o, s.w - 24, me.x, me.y)) continue;
        const key = `${o.id}@${o.x},${o.y}`;
        return a.kind === 'soon' ? { key, label: a.text } : { key, label: actionLabel(a), act: () => doAction(a) };
      }
      return null;
    };
    let nearNow: Near | null = null;
    const useNear = () => nearNow?.act?.();

    const getOff = () => {
      if (!wheel || !world.ferris) return;
      wheel = null;
      const spot = findWalkable(world, world.ferris.x, world.ferris.y + 50);
      me.x = spot.x;
      me.y = spot.y;
    };
    const toggleRide = () => {
      if (!car.vehicleId || wheel) return;
      if (car.driving) {
        if (!world.walkable(car.x, car.y)) return; // can't hop out onto a roof or into the lake
        car.driving = false;
        car.vx = car.vy = 0;
        me.x = car.x;
        me.y = car.y;
      } else if (Math.hypot(me.x - car.x, me.y - car.y) <= RIDE_REACH) {
        car.driving = true;
        target = null;
        me.x = car.x;
        me.y = car.y;
      }
    };
    actions.current = {
      toggleRide,
      getOff,
      teleport: (x, y) => {
        if (wheel || dive) return;
        const spot = canStand(x, y) ? { x, y } : findWalkable(world, x, y);
        target = null;
        me.x = spot.x;
        me.y = spot.y;
        if (car.driving) {
          car.x = spot.x;
          car.y = spot.y;
          car.vx = car.vy = 0;
        }
      },
    };

    // ---- input ----
    const keyMap: Record<string, keyof typeof keys> = {
      ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
      ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
      ShiftLeft: 'run', ShiftRight: 'run',
    };
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen.current || typing(e) || e.altKey || e.ctrlKey || e.metaKey) return;
      const k = keyMap[e.code];
      if (k) {
        keys[k] = true;
        if (k !== 'run') {
          target = null;
          e.preventDefault();
        }
      } else if ((e.code === 'Space' || e.code === 'Enter') && !(e.target as HTMLElement | null)?.closest?.('button, a')) {
        e.preventDefault();
        if (!e.repeat) useNear();
      } else if (e.code === 'KeyE' && !e.repeat) toggleRide();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = keyMap[e.code];
      if (k) keys[k] = false;
    };
    const release = () => Object.assign(keys, { up: false, down: false, left: false, right: false, run: false });

    const onPointerDown = (e: PointerEvent) => {
      if (wheel) return;
      const r = canvas.getBoundingClientRect();
      const wx = camX + (e.clientX - r.left) / zoom;
      const wy = camY + (e.clientY - r.top) / zoom;
      // Another player?
      const who = [...drawnWalkers].reverse().find((w) => wx > w.x1 && wx < w.x2 && wy > w.y1 && wy < w.y2);
      if (who) {
        setCardFor(who.userId);
        const p = playersRef.current;
        if (!p.data?.some((pl) => pl.id === who.userId)) void p.refetch();
        return;
      }
      if (!car.driving) {
        for (const n of npcs) {
          if (Math.abs(wx - n.x) < NPC_SIZE / 2 && wy < n.y + 6 && wy > n.y - NPC_SIZE) {
            target = { ...findWalkable(world, n.x, n.y + 40), then: () => sayHi(n) };
            return;
          }
        }
        // Your parked ride: walk over and hop in.
        if (car.vehicleId && Math.abs(wx - car.x) < RIDE_W / 2 && wy > car.y - RIDE_H && wy < car.y + 10) {
          target = { ...findWalkable(world, car.x, car.y + 20), then: toggleRide };
          return;
        }
      }
      // A home on a lot?
      const lot = live.current.lots.find((l) => Math.abs(wx - l.x) < l.w / 2 && wy > l.y - l.w * 0.9 && wy < l.y + 8);
      if (lot) {
        const door = findWalkable(world, lot.x, lot.y + 40);
        target = { ...door, then: lotAction(lot).act };
        return;
      }
      // A building or sign? Go to its door, then use it. Front-most first.
      const hit = interactive
        .filter(({ o, s }) => wx > o.x - s.ax && wx < o.x - s.ax + s.w && wy > o.y - s.ay && wy < o.y + 8)
        .sort((p, q) => q.o.y - p.o.y)[0];
      if (hit) {
        const door = findWalkable(world, hit.o.x, hit.o.y + 40);
        target = { ...door, then: hit.a.kind === 'soon' ? undefined : () => doAction(hit.a) };
        return;
      }
      target = { x: wx, y: wy };
    };

    // ---- the loop ----
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      const L = live.current;

      // The ride you picked in your garage changed: it shows up beside you.
      if (car.vehicleId !== L.rideId) {
        car.driving = false;
        car.alt = 0;
        townMemory.world = null;
        placeRide();
      }
      if (wheel && Date.now() >= wheel.until) getOff();
      // Switched to a land pet out in the sea (or a home popped up where you stood): to the nearest land.
      if (!car.driving && !wheel && !dive && !canStand(me.x, me.y)) {
        const spot = findWalkable(world, me.x, me.y);
        me.x = spot.x;
        me.y = spot.y;
        target = null;
      }
      if (dive && !dive.gone && clock - dive.at >= DIVE_SECONDS) {
        dive.gone = true;
        leaveTo('/house');
      }

      const frozen = !!wheel || !!dive;
      let dx = frozen ? 0 : (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      let dy = frozen ? 0 : (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      const pos = car.driving ? car : me;
      if (!dx && !dy && target && !frozen) {
        const tx = target.x - pos.x;
        const ty = target.y - pos.y;
        const dist = Math.hypot(tx, ty);
        if (dist < (car.driving ? 30 : 8)) {
          const then = target.then;
          target = null;
          then?.();
        } else {
          dx = tx / dist;
          dy = ty / dist;
        }
      }
      const len = Math.hypot(dx, dy);
      const flying = car.driving && L.flies;
      const canGo = (x: number, y: number) => (flying ? world.inBounds(x, y) : world.walkable(x, y));
      if (car.driving) {
        // Rides speed up and coast to a stop instead of starting and stopping dead.
        const speed = L.rideSpeed;
        const ease = Math.min(1, dt * (len ? 5 : 3));
        car.vx += ((len ? dx / len : 0) * speed - car.vx) * ease;
        car.vy += ((len ? dy / len : 0) * speed - car.vy) * ease;
        const bx = car.x;
        const by = car.y;
        const nx = car.x + car.vx * dt;
        if (canGo(nx, car.y)) car.x = nx;
        else car.vx = 0;
        const ny = car.y + car.vy * dt;
        if (canGo(car.x, ny)) car.y = ny;
        else car.vy = 0;
        if (Math.abs(car.vx) > 20) car.facing = car.vx > 0 ? 1 : -1;
        if (target && car.x === bx && car.y === by && len) target = null;
        me.x = car.x;
        me.y = car.y;
        me.moving = Math.hypot(car.vx, car.vy) > 25;
      } else if (len > 0) {
        const bike = L.delivery.activeRef.current ? DELIVERY_SPEED_MULT : 1;
        const sp = WALK_SPEED * (keys.run ? RUN_FACTOR : 1) * bike * dt;
        const mx = (dx / len) * sp;
        const my = (dy / len) * sp;
        if (Math.abs(mx) > 0.01) me.facing = mx > 0 ? 1 : -1;
        const bx = me.x;
        const by = me.y;
        if (canStand(me.x + mx, me.y + my)) {
          me.x += mx;
          me.y += my;
        } else if (canStand(me.x + mx, me.y)) me.x += mx;
        else if (canStand(me.x, me.y + my)) me.y += my;
        if (target && me.x === bx && me.y === by) target = null; // stuck: give up
        me.moving = true;
      } else me.moving = false;
      if (me.moving) me.t += dt;
      // A flying ride lifts off when you get in and settles when you get out.
      const wantAlt = flying ? HOVER_PX : 0;
      car.alt += (wantAlt - car.alt) * Math.min(1, dt * 4);
      if (Math.abs(wantAlt - car.alt) < 0.5) car.alt = wantAlt;

      L.delivery.tick(dt, me.x, me.y);

      // Near something? Which zone? Which buttons? (React only hears about changes.)
      nearNow = findNear();
      if ((nearNow?.key ?? '') !== nearKey) {
        nearKey = nearNow?.key ?? '';
        setNear(nearNow);
      }
      const nextUi = {
        driving: car.driving,
        nearRide: !!car.vehicleId && !car.driving && !wheel && Math.hypot(me.x - car.x, me.y - car.y) <= RIDE_REACH,
        canLand: !car.driving || world.walkable(car.x, car.y),
        riding: !!wheel,
      };
      const k = `${nextUi.driving}${nextUi.nearRide}${nextUi.canLand}${nextUi.riding}`;
      if (k !== uiKey) {
        uiKey = k;
        setUi(nextUi);
      }
      const z = world.zoneAt(me.x, me.y);
      if (z !== zoneName) {
        zoneName = z;
        setZone({ name: z, at: Date.now() });
      }

      // Tell everyone where we are: often while moving, right away when something changes,
      // and every couple of seconds anyway.
      if (L.chatLive !== sent.live) {
        sent.live = L.chatLive;
        sent.at = 0;
      }
      const riding = car.driving ? car.vehicleId : null;
      const facing = car.driving ? car.facing : me.facing;
      const seat = wheel?.seat ?? null;
      const alt = Math.round((car.driving ? (car.alt / HOVER_PX) * HOVER_ALT : 0) * 100) / 100;
      const moved = Math.abs(sent.x - me.x) > 1 || Math.abs(sent.y - me.y) > 1 || Math.abs(sent.alt - alt) > 0.05;
      if ((moved && now - sent.at >= 100) || me.moving !== sent.moving || facing !== sent.facing || riding !== sent.ride || seat !== sent.seat || now - sent.at >= 2000) {
        L.move({ area: WORLD_AREA, petId: L.pet.id, x: me.x, y: me.y, facing, moving: me.moving, rideId: riding, alt, seat });
        Object.assign(sent, { x: me.x, y: me.y, facing, moving: me.moving, ride: riding, alt, seat, at: now });
      }

      draw(dt);
      raf = requestAnimationFrame(step);
    };

    /** A pet sitting in a Ferris wheel seat: the seat's spot this moment, in world px. */
    const seatSpot = (seatIndex: number) => {
      const f = world.ferris!;
      const a = ferrisAngle(Date.now()) + (seatIndex * Math.PI * 2) / FERRIS.seats;
      return { x: f.hubX + Math.cos(a) * f.radius, y: f.hubY + Math.sin(a) * f.radius };
    };

    const draw = (dt: number) => {
      const L = live.current;
      const viewW = cssW / zoom;
      const viewH = cssH / zoom;
      const focusX = wheel && world.ferris ? world.ferris.hubX : me.x;
      const focusY = wheel && world.ferris ? world.ferris.hubY + 120 : me.y - car.alt;
      camX = Math.max(0, Math.min(world.width - viewW, focusX - viewW / 2));
      camY = Math.max(0, Math.min(world.height - viewH, focusY - 40 - viewH / 2));
      const inView = (x: number, y: number, pad = 200) => x > camX - pad && x < camX + viewW + pad && y > camY - pad && y < camY + viewH + pad * 2;
      ctx.save();
      ctx.fillStyle = '#8fd77a';
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);

      // Ground tiles.
      const T = data.tile;
      for (let r = Math.floor(camY / T); r <= Math.floor((camY + viewH) / T) && r < data.rows; r++) {
        for (let c = Math.floor(camX / T); c <= Math.floor((camX + viewW) / T) && c < data.cols; c++) {
          const tile = img(`${WORLD_BASE}/tiles/r${r}_c${c}.webp`);
          if (tile) ctx.drawImage(tile, c * T, r * T, T + 1, T + 1);
        }
      }

      // Sprites, homes, characters, players and you, back to front.
      type Item = { y: number; draw: () => void };
      const items: Item[] = [];
      const air: (() => void)[] = []; // flying rides and Ferris riders draw over everything
      // Big properties (ranches) cover the lamp posts and such that stood between their two lots.
      const bigLots = L.lots.filter((l) => l.w > LOT_MAX_W);
      for (const d of world.visible(camX, camY, camX + viewW, camY + viewH)) {
        if (d.object === undefined && bigLots.some((l) => Math.abs(d.x - l.x) < l.w / 2 && d.y > l.y - 140 && d.y < l.y + 70)) continue;
        const s = data.sprites[d.sprite]!;
        const w = s.w * d.scale;
        const h = s.h * d.scale;
        const left = d.x - s.ax * d.scale;
        const top = d.y - s.ay * d.scale;
        if (left > camX + viewW || left + w < camX || top > camY + viewH || top + h < camY) continue;
        items.push({
          y: d.y,
          draw: () => {
            const im = img(spriteUrl(data, d.sprite));
            if (im) ctx.drawImage(im, left, top, w, h);
          },
        });
      }
      for (const l of L.lots) {
        if (!inView(l.x, l.y, 400)) continue;
        items.push({
          y: l.y,
          draw: () => {
            if (l.art) {
              const im = art.ui(l.art);
              if (im) {
                const h = (l.w * (im.naturalHeight || 1)) / (im.naturalWidth || 1);
                ctx.drawImage(im, l.x - l.w / 2, l.y - h, l.w, h);
              }
            } else {
              const im = img(`${WORLD_BASE}/sprites/plot-sign.webp`);
              const s = data.sprites['plot-sign'];
              if (im && s) ctx.drawImage(im, l.x - s.ax, l.y - s.ay, s.w, s.h);
            }
            if (l.owner) {
              const who = l.owner.me ? 'Your home' : l.owner.name;
              nameTag(ctx, l.sea ? `${who}: under the sea at Shell Bay` : who, l.x, l.y + 30, l.owner.me);
            }
          },
        });
      }
      // The ranches' Puffhens waddle about their pens, stopping now and then to peck.
      world.critters.forEach((c, i) => {
        if (!inView(c.x, c.y)) return;
        const t = clock * 0.35 + i * 1.9;
        const x = c.x + Math.sin(t) * 30;
        const facing: 1 | -1 = Math.cos(t) > 0 ? 1 : -1;
        const peck = Math.max(0, Math.sin(clock * 2.3 + i * 3.1) - 0.7) * 14;
        items.push({
          y: c.y,
          draw: () => {
            drawShadow(ctx, x, c.y, CRITTER_SIZE);
            const im = art.pet(critterLook(i));
            if (im) drawFlipped(ctx, im, x, c.y - CRITTER_SIZE * 0.95 + peck, CRITTER_SIZE, facing);
          },
        });
      });
      for (const n of npcs) {
        if (!inView(n.x, n.y)) continue;
        const sway = Math.sin(clock * 0.6 + n.x) * 18;
        items.push({
          y: n.y,
          draw: () => {
            drawShadow(ctx, n.x + sway, n.y, NPC_SIZE);
            const im = art.pet(npcLook(n.speciesId));
            if (im) drawFlipped(ctx, im, n.x + sway, n.y - NPC_SIZE * 0.95, NPC_SIZE, Math.cos(clock * 0.6 + n.x) > 0 ? 1 : -1);
            nameTag(ctx, n.name, n.x + sway, n.y - NPC_SIZE - 6);
            const said = talk.get(n.id);
            if (said && said.until > clock) bubble(ctx, said.line, n.x + sway, n.y - NPC_SIZE - 34);
          },
        });
      }

      // Other players.
      const seen = new Set<string>();
      drawnWalkers = [];
      for (const w of chat.walkers.get().values()) {
        if (w.userId === meId || w.area !== WORLD_AREA) continue;
        seen.add(w.userId);
        let s = shown.get(w.userId);
        if (!s || Math.hypot(s.x - w.x, s.y - w.y) > 800) shown.set(w.userId, (s = { x: w.x, y: w.y, alt: w.alt ?? 0 }));
        const ease = Math.min(1, dt * 10);
        s.x += (w.x - s.x) * ease;
        s.y += (w.y - s.y) * ease;
        s.alt += ((w.alt ?? 0) - s.alt) * ease;
        const sx = s.x;
        const sy = s.y;
        const altPx = (s.alt / HOVER_ALT) * HOVER_PX;
        if (w.seat !== null && w.seat !== undefined && world.ferris) {
          const seatIndex = w.seat;
          air.push(() => drawSeat(ctx, art, seatSpot(seatIndex), seatIndex, w.pet, w.displayName));
          continue;
        }
        if (!inView(sx, sy)) continue;
        const bubbleText = L.bubbles[w.userId];
        const swim = !w.rideId && !!catalog.speciesById(w.pet.speciesId)?.marine && world.inSea(sx, sy);
        const drawIt = () => drawWalker(ctx, art, w, sx, sy, altPx, clock, bubbleText, swim);
        if (altPx > 4) air.push(drawIt);
        else items.push({ y: sy, draw: drawIt });
        const hw = (w.rideId ? RIDE_W : PET_SIZE) / 2;
        const h = w.rideId ? RIDE_H : PET_SIZE;
        drawnWalkers.push({ userId: w.userId, x1: sx - hw, x2: sx + hw, y1: sy - altPx - h, y2: sy - altPx + 6 });
      }
      for (const id of shown.keys()) if (!seen.has(id)) shown.delete(id);

      // Your parked ride (or the one you're driving, with you in it).
      if (car.vehicleId && inView(car.x, car.y)) {
        const vehicleId = car.vehicleId;
        const drawCar = () => {
          drawShadow(ctx, car.x, car.y, RIDE_W * (car.alt > 4 ? 0.7 : 1));
          const im = art.ride(vehicleId, car.driving ? L.look : null);
          if (im) {
            const tilt = car.alt > 4 ? (Math.min(1, Math.hypot(car.vx, car.vy) / Math.max(1, L.rideSpeed)) * 7 * Math.PI) / 180 : 0;
            ctx.save();
            ctx.translate(car.x, car.y - car.alt);
            if (car.facing < 0) ctx.scale(-1, 1);
            ctx.rotate(tilt);
            ctx.drawImage(im, -RIDE_W / 2, -RIDE_H, RIDE_W, RIDE_H);
            ctx.restore();
          }
          if (!car.driving) nameTag(ctx, 'Your ride', car.x, car.y + 24);
          else {
            const said = L.bubbles[meId ?? ''];
            if (said) bubble(ctx, said, car.x, car.y - car.alt - RIDE_H - 8);
          }
        };
        if (car.alt > 4) air.push(drawCar);
        else items.push({ y: car.y, draw: drawCar });
      }

      // You (on foot, on the delivery bike, or in a Ferris wheel seat).
      if (wheel && world.ferris) {
        const seatIndex = wheel.seat;
        air.push(() => drawSeat(ctx, art, seatSpot(seatIndex), seatIndex, L.look, null));
      } else if (!car.driving && L.marine && world.inSea(me.x, me.y)) {
        // Swimming (and maybe diving down home).
        const sink = dive ? Math.min(1, (clock - dive.at) / DIVE_SECONDS) : 0;
        items.push({
          y: me.y,
          draw: () => {
            const im = art.pet({ ...L.look, swim: true });
            if (im) drawSwimmer(ctx, im, me.x, me.y, PET_SIZE, me.facing, clock, sink);
            const said = L.bubbles[meId ?? ''];
            if (said && !sink) bubble(ctx, said, me.x, me.y - PET_SIZE * 0.75);
          },
        });
      } else if (!car.driving) {
        items.push({
          y: me.y,
          draw: () => {
            drawShadow(ctx, me.x, me.y, PET_SIZE);
            // On a delivery run you pedal the shop's bike: wheels on the ground, pet on the seat.
            const onBike = L.delivery.activeRef.current;
            let seatY = me.y;
            if (onBike) {
              const bike = art.ui('place-pizza-bike');
              const bw = PET_SIZE * 1.3;
              const bh = bike ? (bw * (bike.naturalHeight || 2)) / (bike.naturalWidth || 3) : bw * 0.66;
              seatY = me.y - bh * 0.45;
              if (bike) {
                ctx.save();
                ctx.translate(me.x, me.y);
                if (me.facing < 0) ctx.scale(-1, 1);
                ctx.drawImage(bike, -bw / 2, -bh, bw, bh);
                ctx.restore();
              }
            }
            const bob = me.moving && !onBike ? -Math.abs(Math.sin(me.t * 12)) * 6 : 0;
            const im = art.pet(L.look);
            if (im) drawFlipped(ctx, im, me.x, seatY - PET_SIZE * 0.95 + bob, PET_SIZE, me.facing);
            const said = L.bubbles[meId ?? ''];
            if (said) bubble(ctx, said, me.x, me.y - PET_SIZE - 10);
          },
        });
      }

      items.sort((a, b) => a.y - b.y);
      for (const it of items) it.draw();
      for (const fn of air) fn();

      // Pizza Delivery: a bouncing arrow over whoever ordered.
      const hud = L.delivery.hud;
      const targetObj = hud.active && hud.targetId ? world.placeSpot(hud.targetId) : null;
      const arrowColor = '#FF8C42';
      if (targetObj) {
        const s = data.sprites[targetObj.id];
        arrow(ctx, targetObj.x, targetObj.y - (s?.ay ?? 200) + 10 + Math.sin(clock * 6) * 8, arrowColor, 1);
      }
      ctx.restore();

      // ...and an arrow at the edge of the screen pointing to it when it's off screen.
      if (targetObj) {
        const sx = (targetObj.x - camX) * zoom;
        const sy = (targetObj.y - 100 - camY) * zoom;
        if (sx < 0 || sy < 0 || sx > cssW || sy > cssH) {
          const cx = cssW / 2;
          const cy = cssH / 2;
          const ang = Math.atan2(sy - cy, sx - cx);
          const reach = Math.min((cssW / 2 - 44) / Math.max(0.001, Math.abs(Math.cos(ang))), (cssH / 2 - 44) / Math.max(0.001, Math.abs(Math.sin(ang))));
          ctx.save();
          ctx.translate(cx + Math.cos(ang) * reach, cy + Math.sin(ang) * reach);
          ctx.rotate(ang - Math.PI / 2);
          arrow(ctx, 0, 0, arrowColor, 0.7);
          ctx.restore();
        }
      }

      // Minimap marker.
      if (dotRef.current) {
        dotRef.current.style.left = `${(me.x / world.width) * 100}%`;
        dotRef.current.style.top = `${(me.y / world.height) * 100}%`;
      }
      if (viewRef.current) {
        const v = viewRef.current.style;
        v.left = `${(camX / world.width) * 100}%`;
        v.top = `${(camY / world.height) * 100}%`;
        v.width = `${(viewW / world.width) * 100}%`;
        v.height = `${(viewH / world.height) * 100}%`;
      }
    };

    // Dev builds: tests can read where you are and what's near.
    if (import.meta.env.DEV) (window as unknown as { __world: unknown }).__world = { me, car, near: () => nearNow?.label ?? null, wheel: () => wheel };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    canvas.addEventListener('pointerdown', onPointerDown);
    raf = requestAnimationFrame(step);
    return () => {
      remember();
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      canvas.removeEventListener('pointerdown', onPointerDown);
    };
  }, [world, art, catalog, npcs, navigate, chat.walkers, meId]);

  const zoneShown = zone && Date.now() - zone.at < 3000 ? zone.name : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!zone) return;
    const id = setTimeout(() => tick((n) => n + 1), 3100);
    return () => clearTimeout(id);
  }, [zone]);

  const goHomeQuick = () => {
    if (myLot?.sea) {
      const spot = catalog.speciesById(pet.speciesId)?.marine ? world.seaSpot : world.beachSpot;
      actions.current.teleport(spot.x, spot.y);
    } else if (myLot) actions.current.teleport(myLot.x, myLot.y + 50);
    else navigate('/house');
  };
  const showRideButton = !!ride && !ui.riding && (ui.driving ? ui.canLand : ui.nearRide);
  const hint = ui.riding
    ? 'Enjoy the view! You hop off when the wheel comes back around.'
    : ui.driving && !ui.canLand
      ? 'Fly over a road or the grass to land.'
      : ui.driving
        ? 'Drive up to a door to go in.'
        : ride
          ? `Walk to your ${ride.name} to hop in (E), or up to a door to go in.`
          : catalog.speciesById(pet.speciesId)?.marine
            ? 'Walk up to a door to go in, or roll down to the sea at Shell Bay for a swim!'
            : 'Walk up to a door to go in, or tap where you want to go.';

  return (
    <div className="world-page">
      <section className="page-head town__head">
        <div>
          <h1>The World</h1>
          <p>Explore, visit your friends, and find new places to play.</p>
        </div>
        {pets.length > 1 && (
          <div className="town__pets" role="group" aria-label="Who's going out?">
            {pets.map((p) => (
              <button
                key={p.id}
                className={`town__pet-pick ${p.id === pet.id ? 'is-picked' : ''}`}
                aria-pressed={p.id === pet.id}
                aria-label={p.name}
                title={p.name}
                onClick={(e) => {
                  setPetId(p.id);
                  e.currentTarget.blur();
                }}
              >
                <PetAvatar speciesId={p.speciesId} colorId={p.colorId} outfit={p.outfit} pose="idle" size={44} />
              </button>
            ))}
          </div>
        )}
      </section>
      <div className="world" ref={wrapRef}>
        <canvas ref={canvasRef} className="world__canvas" />
        <div className="tmap__quicklinks">
          <button type="button" className="tmap__quicklink" aria-label="Teleport to Town Square" data-tip="Teleport to Town Square" data-tip-pos="bottom" onClick={(e) => {
            actions.current.teleport(TOWN_SQUARE.x, TOWN_SQUARE.y);
            e.currentTarget.blur();
          }}>
            <span className="nav-pill__icon">
              <TownIcon size={22} />
            </span>
          </button>
          <button type="button" className="tmap__quicklink" aria-label="Teleport home" data-tip="Teleport home" data-tip-pos="bottom" onClick={(e) => {
            goHomeQuick();
            e.currentTarget.blur();
          }}>
            <span className="nav-pill__icon">
              <HomeIcon size={22} />
            </span>
          </button>
          <button type="button" className="tmap__quicklink" aria-label="Bag" data-tip="Bag" data-tip-pos="bottom" onClick={() => setOpen('bag')}>
            <span className="nav-pill__icon">
              <BagIcon size={22} />
            </span>
          </button>
          <button type="button" className="tmap__quicklink" aria-label="Daily challenges" data-tip="Daily challenges" data-tip-pos="bottom" onClick={() => setOpen('challenges')}>
            <span className="nav-pill__icon">
              <TrophyIcon size={22} />
              {challengesLeft > 0 && <span className="nav-badge">{challengesLeft > 9 ? '9+' : challengesLeft}</span>}
            </span>
          </button>
        </div>
        <div className="world__minimap" aria-label="Map of the world" role="img">
          <img src={`${WORLD_BASE}/minimap.webp`} alt="" draggable={false} />
          <span className="world__minimap-view" ref={viewRef} />
          {myLot && (
            <span className="world__minimap-home" style={{ left: `${(myLot.x / world.width) * 100}%`, top: `${(myLot.y / world.height) * 100}%` }}>
              <HomeIcon size={14} />
            </span>
          )}
          <span className="world__minimap-dot" ref={dotRef} />
        </div>
        {delivery.hud.active && (
          <div className="tmap__delivery-hud arcade__hud">
            <span className="hud-pill">{delivery.hud.secondsLeft}s left</span>
            <span className="hud-pill hud-pill--sun">Delivered {delivery.hud.score}</span>
            {delivery.hud.topping && delivery.hud.targetId && (
              <span className="hud-pill hud-pill--mint">
                <span className="delivery__dot" style={{ background: delivery.hud.topping.color }} /> To{' '}
                {DELIVERY_TARGETS.find((t) => t.id === delivery.hud.targetId)?.name}
              </span>
            )}
            <button className="btn btn--small btn--plain" onClick={delivery.endEarly}>
              End run
            </button>
          </div>
        )}
        {zoneShown && !delivery.hud.active && (
          <div className="world__zone" key={zone!.at}>
            {zoneShown}
          </div>
        )}
      </div>
      <div className="place__bar" aria-live="polite">
        {near?.act ? (
          <button className="btn btn--sun btn--big" onClick={near.act}>
            {near.label}
          </button>
        ) : near ? (
          <span className="world__soon">{near.label}</span>
        ) : null}
        {ride && showRideButton && (
          <button
            className="btn btn--mint"
            onClick={(e) => {
              actions.current.toggleRide();
              e.currentTarget.blur();
            }}
          >
            {ui.driving ? 'Get out' : `Get in the ${ride.name}`}
          </button>
        )}
        {!near && !showRideButton && <span className="town__hint">{hint}</span>}
      </div>
      <p className="muted town__keys">
        Arrow keys or WASD to move (hold Shift to run), Space to go in or say hi, E to get in or out of your ride. Or tap where you want to go.
      </p>
      {roundKey && open !== 'easel' && (
        <div className="place__bar">
          <button className="btn btn--sun" onClick={() => setOpen('easel')}>
            {paintPhase === 'painting' ? 'Back to your painting!' : paintPhase === 'voting' ? 'Time to vote!' : 'See who won the painting round'}
          </button>
        </div>
      )}
      <ChatPanel chat={chat} meId={meId} />
      {open === 'easel' && (
        <Modal wide title="The easel" onClose={() => setOpen(null)}>
          <PaintEasel studio={studio} meId={meId ?? ''} />
        </Modal>
      )}

      {open === 'bag' && (
        <Modal wide title="Your bag" onClose={() => setOpen(null)}>
          <BagContents onNavigate={() => setOpen(null)} />
        </Modal>
      )}
      {open === 'challenges' && (
        <Modal wide title="Daily challenges" onClose={() => setOpen(null)}>
          <ChallengesContents />
        </Modal>
      )}
      {open === 'friends' && (
        <Modal title="Friend board" onClose={() => setOpen(null)}>
          <FriendsPanel />
        </Modal>
      )}
      {open === 'farms' && (
        <Modal title="Farm Fields" onClose={() => setOpen(null)}>
          <FarmChooser />
        </Modal>
      )}
      {cardPlayer && (
        <Modal title={cardPlayer.displayName} onClose={() => setCardFor(null)}>
          <PlayerCard player={cardPlayer} />
        </Modal>
      )}
      {(deliveryResult || deliveryNote) && (
        <Modal
          title="Delivery run!"
          onClose={() => {
            setDeliveryResult(null);
            setDeliveryNote(undefined);
          }}
        >
          {deliveryResult ? (
            <>
              <p className="result__label">Pizzas delivered</p>
              <p className="result__score">{deliveryResult.score}</p>
              <p className="result__earned">
                {deliveryResult.earned > 0 ? (
                  <>
                    You earned <Coins amount={deliveryResult.earned} size={26} />
                  </>
                ) : (
                  'No coins this time.'
                )}
              </p>
              {deliveryResult.capped && <p className="muted">You've reached today's limit for this game. Come back tomorrow for more!</p>}
            </>
          ) : (
            <p className="result__earned">{deliveryNote}</p>
          )}
        </Modal>
      )}
    </div>
  );
}

/** The closest spot a pet can stand, searching outward from (x, y). */
function findWalkable(world: PreparedWorld, x: number, y: number) {
  if (world.walkable(x, y)) return { x, y };
  for (let r = 24; r < 1200; r += 24) {
    for (let a = 0; a < 16; a++) {
      const px = x + Math.cos((a / 16) * Math.PI * 2) * r;
      const py = y + Math.sin((a / 16) * Math.PI * 2) * r;
      if (world.walkable(px, py)) return { x: px, y: py };
    }
  }
  return TOWN_SQUARE;
}

/** Another player: on foot, or in their ride (lifted `altPx` if it flies). */
function drawWalker(ctx: CanvasRenderingContext2D, art: ArtCache, w: TownWalkerDTO, x: number, y: number, altPx: number, clock: number, said: string | undefined, swim: boolean) {
  if (w.rideId) {
    drawShadow(ctx, x, y, RIDE_W * (altPx > 4 ? 0.7 : 1));
    const im = art.ride(w.rideId, w.pet);
    if (im) {
      ctx.save();
      ctx.translate(x, y - altPx);
      if (w.facing < 0) ctx.scale(-1, 1);
      ctx.drawImage(im, -RIDE_W / 2, -RIDE_H, RIDE_W, RIDE_H);
      ctx.restore();
    }
    nameTag(ctx, w.displayName, x, y - altPx - RIDE_H - 4);
    if (said) bubble(ctx, said, x, y - altPx - RIDE_H - 30);
    return;
  }
  if (swim) {
    const im = art.pet({ ...w.pet, swim: true });
    if (im) drawSwimmer(ctx, im, x, y, PET_SIZE, w.facing, clock, 0);
    nameTag(ctx, w.displayName, x, y - PET_SIZE * 0.6);
    if (said) bubble(ctx, said, x, y - PET_SIZE * 0.6 - 28);
    return;
  }
  drawShadow(ctx, x, y, PET_SIZE);
  const bob = w.moving ? -Math.abs(Math.sin(clock * 12)) * 6 : 0;
  const im = art.pet(w.pet);
  if (im) drawFlipped(ctx, im, x, y - PET_SIZE * 0.95 + bob, PET_SIZE, w.facing);
  nameTag(ctx, w.displayName, x, y - PET_SIZE - 6);
  if (said) bubble(ctx, said, x, y - PET_SIZE - 34);
}

const GONDOLA_COLORS = ['#F45B9A', '#4CC3D9', '#FFD23F', '#5ED39A', '#8E7CF0'];

/** A Ferris wheel gondola hanging from `spot` (its pivot on the rim), with a pet riding in it. */
function drawSeat(ctx: CanvasRenderingContext2D, art: ArtCache, spot: { x: number; y: number }, seat: number, look: PetLook, name: string | null) {
  const color = GONDOLA_COLORS[seat % GONDOLA_COLORS.length]!;
  const { x, y } = spot;
  ctx.strokeStyle = '#2a2350';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  // Hangers, roof, then the pet, then the bucket in front of it.
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + 10);
  ctx.moveTo(x - 32, y + 22);
  ctx.lineTo(x - 32, y + 62);
  ctx.moveTo(x + 32, y + 22);
  ctx.lineTo(x + 32, y + 62);
  ctx.stroke();
  const im = art.pet(look);
  if (im) ctx.drawImage(im, x - 33, y + 14, 66, 66);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 24, y + 8);
  ctx.lineTo(x + 24, y + 8);
  ctx.lineTo(x + 40, y + 20);
  ctx.lineTo(x - 40, y + 20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x - 38, y + 60, 76, 26, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFD23F';
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (name) nameTag(ctx, name, x, y - 8);
}

/** A sea pet swimming: the top half above the water, the rest faded under it, with ripples.
 *  `sink` (0..1) takes it down under the water for a dive. */
function drawSwimmer(ctx: CanvasRenderingContext2D, im: CanvasImageSource, x: number, y: number, size: number, facing: 1 | -1, clock: number, sink: number) {
  const bob = Math.sin(clock * 2.4 + x * 0.01) * 3 * (1 - sink);
  const water = y - size * 0.1;
  const top = water - size * 0.55 + bob + sink * size * 0.9;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - size, water - size * 2, size * 2, size * 2);
  ctx.clip();
  drawFlipped(ctx, im, x, top, size, facing);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - size, water, size * 2, size * 1.5);
  ctx.clip();
  ctx.globalAlpha = 0.35 * (1 - sink);
  drawFlipped(ctx, im, x, top, size, facing);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(255,255,255,${0.85 * (1 - sink * 0.6)})`;
  const grow = sink * size * 0.5;
  ctx.beginPath();
  ctx.ellipse(x, water, size * 0.42 + Math.sin(clock * 3) * 3 + grow, size * 0.1 + grow * 0.25, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.ellipse(x, water + 4, size * 0.58 + Math.sin(clock * 3 + 1.5) * 4 + grow * 1.4, size * 0.14 + grow * 0.35, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (sink > 0) {
    // A splash of bubbles as it goes under.
    ctx.globalAlpha = 1 - sink;
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * size * 0.4 * (0.5 + sink), water - Math.abs(Math.sin(a)) * size * 0.5 * sink - 6, 3 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawShadow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = 'rgba(42,35,80,0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y - 2, size * 0.32, size * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawFlipped(ctx: CanvasRenderingContext2D, im: CanvasImageSource, cx: number, top: number, size: number, facing: 1 | -1) {
  ctx.save();
  ctx.translate(cx, top);
  if (facing < 0) ctx.scale(-1, 1);
  ctx.drawImage(im, -size / 2, 0, size, size);
  ctx.restore();
}

function nameTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, highlight = false) {
  ctx.font = '700 15px Fredoka, sans-serif';
  const w = ctx.measureText(text).width + 14;
  ctx.fillStyle = highlight ? '#FFD23F' : 'rgba(255,248,236,0.92)';
  ctx.strokeStyle = '#2a2350';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 18, w, 20, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a2350';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 3);
}

function bubble(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.font = '600 17px Fredoka, sans-serif';
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > 230 && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  lines.push(line);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24;
  const h = lines.length * 21 + 14;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#2a2350';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a2350';
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, x, y - h + 26 + i * 21));
}

/** A fat arrow (the delivery marker) with its tip at (x, y), pointing down. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#2a2350';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-14, -58);
  ctx.lineTo(14, -58);
  ctx.lineTo(14, -30);
  ctx.lineTo(30, -30);
  ctx.lineTo(0, 0);
  ctx.lineTo(-30, -30);
  ctx.lineTo(-14, -30);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
