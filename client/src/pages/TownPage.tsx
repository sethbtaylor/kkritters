// The town: a map of streets running across and down, seen from the front and a little above
// (like a room in the house). Walk your pet anywhere on it, or hop in your ride and drive (or
// fly over the rooftops, in a helicopter). Going through a door opens that place. Nothing here
// touches Plinks; it's just a way to get around.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { GARAGE_ROOM, STARTER_HOME, STAT_KEYS, STREET_AREA, type FinishGameResponse, type NeighborHomeDTO, type PetDTO } from '@kk/shared';
import { ApiError } from '../api/client.ts';
import { useCatalogLookup, useChallenges, useFinishGame, useGarage, useHouse, useMe, useNeighborhood, useParkPlayers, usePets, useSeason, type CatalogLookup } from '../api/hooks.ts';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { RideAvatar } from '../art/RideAvatar.tsx';
import { BagContents } from '../components/BagContents.tsx';
import { ChallengesContents } from '../components/ChallengesContents.tsx';
import { ChatPanel } from '../components/Chat.tsx';
import { FerrisWheel } from '../components/FerrisWheel.tsx';
import { FriendsPanel, PlayerCard } from '../components/Friends.tsx';
import {
  ArrowIcon,
  BagIcon,
  BallIcon,
  BowlIcon,
  CarIcon,
  CoinIcon,
  DiceIcon,
  GameIcon,
  HeartIcon,
  HomeIcon,
  LampIcon,
  MailIcon,
  PawIcon,
  ShirtIcon,
  ShopIcon,
  TownIcon,
  TradeIcon,
  TrophyIcon,
  WallpaperIcon,
} from '../components/Icons.tsx';
import { Modal } from '../components/Modal.tsx';
import { PaintEasel } from '../components/PaintEasel.tsx';
import { RideChooser } from '../components/RideChooser.tsx';
import { SeasonBadge, SeasonSky } from '../components/Season.tsx';
import { depth, ParkStanding, PET_CELLS, RIDE_CELLS, StreetWalkers } from '../components/StreetWalkers.tsx';
import { useToast } from '../components/Toast.tsx';
import { TownNpcs } from '../components/TownNpcs.tsx';
import { Coins, ErrorBox, Loading, StatBar } from '../components/ui.tsx';
import { useLeaveAreaOnClose, useLobbyChat } from '../lib/chat.ts';
import { useLiveStats } from '../lib/hooks.ts';
import { usePaintStudio } from '../lib/painting.ts';
import {
  bottomSeat,
  buildTownMap,
  doorAt,
  FERRIS,
  HOVER_CELLS,
  homeCells,
  isOpen,
  RIDE_REACH,
  RIDE_SPEED_FACTOR,
  WALK_SPEED,
  type Door,
  type TownMap,
} from '../town/map.ts';
import { DELIVERY_SPEED_MULT, DELIVERY_TARGETS, useDeliveryMode, type DeliveryTopping } from '../town/delivery.ts';
import { leftPlaces, townMemory as memory, type TownMotion } from '../town/memory.ts';
import { NPCS, npcAt, type Npc } from '../town/npcs.ts';
import { cellKey, findPath, type Cell } from '../town/places.ts';

export function TownPage() {
  const catalog = useCatalogLookup();
  const pets = usePets();
  const garage = useGarage();
  const house = useHouse();
  const hood = useNeighborhood();
  const me = useMe().data;

  if (!catalog || pets.isLoading || garage.isLoading || hood.isLoading || !me) return <Loading />;
  const error = pets.error ?? garage.error ?? hood.error;
  if (error) return <ErrorBox error={error} />;
  if (!pets.data?.length) {
    return (
      <div className="card empty empty--big">
        <h2>Welcome to town!</h2>
        <p>Every adventure starts with a pet. Adopt your first one, then walk it home, to the shops, the arcade and the park.</p>
        <Link to="/adopt" className="btn btn--sun">
          Adopt a pet
        </Link>
      </div>
    );
  }
  return (
    <TownView
      catalog={catalog}
      pets={pets.data}
      rideId={garage.data?.activeVehicle ?? null}
      homeId={house.data?.homeId ?? STARTER_HOME}
      meId={me.id}
      neighbors={hood.data ?? []}
    />
  );
}

interface Ui {
  door: Door | null;
  /** A townsperson you're standing next to. */
  npc: Npc | null;
  nearRide: boolean;
  driving: boolean;
  moving: boolean;
  /** Flying over a roof (or anywhere you can't stand), so you can't hop out here. */
  overRoof: boolean;
}

const sameUi = (a: Ui, b: Ui) =>
  a.door?.id === b.door?.id && a.npc?.id === b.npc?.id && a.nearRide === b.nearRide && a.driving === b.driving && a.moving === b.moving && a.overRoof === b.overRoof;

/** How long a townsperson's line stays up. */
const SAY_MS = 4_500;

/** Where you start: where you left off, or in front of your home with the ride at its parking spot. */
function startingMotion(map: TownMap, rideId: string | null): TownMotion {
  const home = map.homeSpot ?? { x: 8, y: 20 };
  const fresh: TownMotion = {
    x: home.x + 0.5,
    y: home.y + 0.75,
    facing: 1,
    rideX: map.parking.x,
    rideY: map.parking.y,
    rideFacing: 1,
    driving: false,
  };
  const last = memory.motion;
  if (!last) return fresh;
  const inside = (x: number, y: number) => x > 0 && y > 0 && x < map.cols && y < map.rows;
  // A new or swapped ride waits at the parking spot by your home.
  const sameRide = rideId !== null && rideId === memory.rideId && inside(last.rideX, last.rideY);
  const driving = sameRide && last.driving;
  return {
    ...last,
    x: inside(last.x, last.y) ? last.x : fresh.x,
    y: inside(last.x, last.y) ? last.y : fresh.y,
    rideX: sameRide ? last.rideX : map.parking.x,
    rideY: sameRide ? last.rideY : map.parking.y,
    driving,
  };
}

/** The shadow under a flying ride. */
const SHADOW_CELLS = 1.8;
/** Map art that changes color with the seasons (leaves turn orange, frost in winter). */
const PLANTS = new Set(['park-tree', 'town-hedge']);
/** Feet sit this far into a cell when walking a path. */
const FEET = 0.75;

/** A small icon on the minimap for each door worth finding at a glance, keyed by its id. */
const DOOR_ICON: Record<string, typeof CarIcon> = {
  ride_shop: CarIcon,
  parking: CarIcon,
  treats: BowlIcon,
  furniture: LampIcon,
  clothes: ShirtIcon,
  doctor: HeartIcon,
  post_office: MailIcon,
  arcade: GameIcon,
  job_office: CoinIcon,
  adoption: PawIcon,
  real_estate: HomeIcon,
  pizza: ShopIcon,
  soda: ShopIcon,
  'friend-board': TradeIcon,
  easel: WallpaperIcon,
  ferris: DiceIcon,
  sports: BallIcon,
};

/** One marker on the minimap: a pale badge with an icon, sized relative to the map's height. */
function MinimapPin({ x, y, rows, Icon }: { x: number; y: number; rows: number; Icon: typeof CarIcon }) {
  const r = Math.max(2.2, rows / 13);
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#fff8ec" stroke="var(--ink)" strokeWidth={r * 0.18} />
      <Icon size={r * 1.3} x={x - (r * 1.3) / 2} y={y - (r * 1.3) / 2} />
    </g>
  );
}

interface Props {
  catalog: CatalogLookup;
  pets: PetDTO[];
  rideId: string | null;
  homeId: string;
  meId: string;
  /** Everyone's home, in lot order. */
  neighbors: NeighborHomeDTO[];
}

function TownView({ catalog, pets, rideId, homeId, meId, neighbors }: Props) {
  const { data: manifest } = useManifest();
  const navigate = useNavigate();
  const hasGarage = !!catalog.home(homeId)?.roomTypeIds.includes(GARAGE_ROOM);
  const challengesLeft = useChallenges().data?.challenges.filter((c) => !c.done).length ?? 0;
  const map = useMemo(() => {
    const homes = neighbors.map((n) => {
      // Your own home: the house you just moved into, even before the list catches up.
      const h = catalog.home(n.userId === meId ? homeId : n.homeId);
      return { userId: n.userId, name: n.displayName, art: h?.art ?? 'town-apartment', w: homeCells(h?.streetWidth) };
    });
    return buildTownMap({ homes, meId, hasGarage });
  }, [neighbors, catalog, meId, homeId, hasGarage]);
  // A schematic overview, redrawn only when the map itself changes (not every frame).
  const minimapBg = useMemo(
    () => (
      <>
        <rect x={0} y={0} width={map.cols} height={map.rows} fill="#8fd77a" />
        {map.water.map((r, i) => <rect key={`w${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#5aa7e0" />)}
        {map.sand.map((r, i) => <rect key={`s${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#e6d08a" />)}
        {map.paths.map((r, i) => <rect key={`p${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#d8cf9a" />)}
        {map.sidewalks.map((r, i) => <rect key={`sw${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#c7c2d8" />)}
        {map.roads.map((r, i) => <rect key={`r${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#8d88ac" />)}
        {map.sprites.map((sp) => <rect key={sp.key} x={sp.x} y={sp.base - 1} width={sp.w} height={1} fill="#3b3450" />)}
        {map.doors.flatMap((door) => {
          const DoorIconArt = DOOR_ICON[door.id];
          if (!DoorIconArt) return [];
          const cx = door.cells.reduce((sum, c) => sum + c.x, 0) / door.cells.length + 0.5;
          const cy = door.cells[0]!.y;
          return [<MinimapPin key={door.id} x={cx} y={cy} rows={map.rows} Icon={DoorIconArt} />];
        })}
        {map.homeSpot && <MinimapPin x={map.homeSpot.x + 0.5} y={map.homeSpot.y} rows={map.rows} Icon={HomeIcon} />}
      </>
    ),
    [map],
  );
  const [parkingOpen, setParkingOpen] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [challengesOpen, setChallengesOpen] = useState(false);
  const [petId, setPetId] = useState(() => pets.find((p) => p.id === memory.petId)?.id ?? pets[0]!.id);
  const pet = pets.find((p) => p.id === petId) ?? pets[0]!;
  const { stats: petStats } = useLiveStats(pet);
  const ride = rideId ? catalog.vehicle(rideId) : undefined;
  const rideSpeed = WALK_SPEED * (ride?.speed ?? 3) * RIDE_SPEED_FACTOR;
  const flies = !!ride?.flies;
  const art = (key: string) => {
    const src = manifest?.ui[key]?.src ?? manifest?.items[key]?.src;
    return src ? assetUrl(src) : undefined;
  };

  // Pizza Delivery: ride the real street to whoever ordered a pizza. The Pizza shop's bike
  // fixture starts the round (townMemory.pendingDelivery); this hook runs it on the map itself.
  const toast = useToast();
  const deliveryToppings = useMemo<DeliveryTopping[]>(() => {
    const shift = catalog.minigame('pizza_shift');
    const step = shift?.kind === 'kitchen' ? shift.steps.find((s) => s.id === 'toppings') : undefined;
    return step?.options.map((o) => ({ id: o.id, name: o.name, color: o.color })) ?? [];
  }, [catalog]);
  const deliveryGame = catalog.minigame('pizza_delivery');
  const deliveryRoundSeconds = deliveryGame && deliveryGame.kind === 'delivery' ? deliveryGame.roundSeconds ?? 90 : 90;
  const [deliveryResult, setDeliveryResult] = useState<FinishGameResponse | null>(null);
  const [deliveryNote, setDeliveryNote] = useState<string | undefined>(undefined);
  const finishDelivery = useFinishGame('pizza_delivery');
  const delivery = useDeliveryMode({
    doorIdAt: (x, y) => doorAt(map, x, y)?.id ?? null,
    toppings: deliveryToppings,
    roundSeconds: deliveryRoundSeconds,
    onFinish: (sessionId, score) => {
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
      );
    },
  });
  const deliveryTickRef = useRef(delivery.tick);
  deliveryTickRef.current = delivery.tick;
  const bikeRef = useRef<HTMLImageElement>(null);

  // The friend board and the easel open right here on the map now.
  const [open, setOpen] = useState<'friends' | 'easel' | null>(null);
  const studio = usePaintStudio(true);
  const paintPhase = studio.state?.joined ? studio.state.phase : null;
  const roundKey = paintPhase && paintPhase !== 'lobby' ? `${studio.state?.roundId}:${paintPhase}` : null;
  useEffect(() => {
    if (roundKey?.endsWith(':painting')) setOpen('easel');
  }, [roundKey]);
  // Riding the Ferris wheel: which seat, and when the turn is over.
  const [riding, setRiding] = useState<{ seat: number; until: number } | null>(null);
  const ridingRef = useRef(riding);
  ridingRef.current = riding;
  // What the townsfolk are saying, and which line each says next.
  const [saying, setSaying] = useState<Record<string, string>>({});
  const nextLine = useRef(new Map<string, number>());
  const talkTo = (npcId: string) => {
    const npc = NPCS.find((n) => n.id === npcId);
    if (!npc) return;
    const i = nextLine.current.get(npcId) ?? 0;
    nextLine.current.set(npcId, i + 1);
    const line = npc.lines[i % npc.lines.length]!;
    setSaying((s) => ({ ...s, [npcId]: line }));
    setTimeout(() => setSaying((s) => (s[npcId] === line ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== npcId)) : s)), SAY_MS);
  };

  const motion = useRef<TownMotion | null>(null);
  motion.current ??= startingMotion(map, rideId);
  const sim = useRef({ vx: 0, vy: 0, alt: motion.current.driving && flies ? HOVER_CELLS : 0, path: [] as Cell[], then: null as Door | null });
  const held = useRef({ left: false, right: false, up: false, down: false });
  const [cell, setCell] = useState(48);
  const cellRef = useRef(cell);
  cellRef.current = cell;
  const view = useRef({ w: 800, h: 480 });
  const cam = useRef<{ x: number; y: number } | null>(null);
  const [ui, setUi] = useState<Ui>(() => ({ door: null, npc: null, nearRide: false, driving: motion.current!.driving, moving: false, overRoof: false }));
  const uiRef = useRef(ui);

  // Other players around town, live.
  const chat = useLobbyChat(true);
  useLeaveAreaOnClose(STREET_AREA);
  const players = useParkPlayers();
  const season = useSeason().data?.season;
  const friendIds = useMemo(() => new Set((players.data ?? []).filter((p) => p.friend === 'friends').map((p) => p.id)), [players.data]);
  const [cardFor, setCardFor] = useState<string | null>(null);
  const cardPlayer = cardFor ? players.data?.find((p) => p.id === cardFor) : undefined;
  // What we last told everyone. Reset on (re)connect so we're shown right away.
  const sent = useRef({ x: -1, y: -1, facing: 1 as 1 | -1, moving: false, ride: null as string | null, alt: 0, seat: null as number | null, at: 0 });
  useEffect(() => {
    if (chat.status === 'live') sent.current.at = 0;
  }, [chat.status]);
  const tell = useRef({ move: chat.move, petId: pet.id });
  tell.current = { move: chat.move, petId: pet.id };

  const sceneRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const petRef = useRef<HTMLDivElement>(null);
  const petFlipRef = useRef<HTMLDivElement>(null);
  const rideRef = useRef<HTMLDivElement>(null);
  const rideFlipRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const minimapDotRef = useRef<SVGCircleElement>(null);
  const minimapViewRef = useRef<SVGRectElement>(null);

  // Remember where everyone was for next time.
  useEffect(
    () => () => {
      memory.motion = { ...motion.current! };
      memory.rideId = rideId;
    },
    [rideId],
  );
  useEffect(() => {
    memory.petId = petId;
  }, [petId]);
  useEffect(() => {
    leftPlaces();
    memory.world = null; // back in the grid town: buildings lead back here again
  }, []);

  // About fifteen cells across, so buildings stay a nice size on any screen.
  useLayoutEffect(() => {
    const el = sceneRef.current;
    if (!el) return;
    const measure = () => {
      view.current = { w: el.clientWidth, h: el.clientHeight };
      setCell(Math.round(Math.min(58, Math.max(34, el.clientWidth / 15))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const goThrough = (door: Door) => {
    const m = motion.current!;
    // Driving up to a door parks the ride right there.
    if (m.driving) {
      m.driving = false;
      sim.current.vx = sim.current.vy = 0;
    }
    sim.current.path = [];
    sim.current.then = null;
    if (door.kind === 'parking' && !hasGarage) setParkingOpen(true);
    else if (door.kind === 'friends' || door.kind === 'easel') setOpen(door.kind);
    else if (door.kind === 'wheel') {
      // Get into the seat at the bottom; the ride lasts one full turn.
      const now = Date.now();
      setRiding({ seat: bottomSeat(now), until: now + FERRIS.turnMs });
    } else if (door.to) {
      // Games' "Back to..." link brings you back to the park.
      if (door.to.startsWith('/games/')) memory.lastPlaceId = 'park';
      navigate(door.to);
    }
  };
  const getOff = () => {
    const m = motion.current!;
    m.x = FERRIS.x + 0.5;
    m.y = FERRIS.base + 0.75;
    setRiding(null);
  };
  const getOffRef = useRef(getOff);
  getOffRef.current = getOff;
  const goRef = useRef(goThrough);
  goRef.current = goThrough;
  const actions = useRef({ goIn: () => {}, toggleRide: () => {} });
  actions.current.goIn = () => {
    if (ridingRef.current) return getOff();
    const m = motion.current!;
    const door = doorAt(map, m.x, m.y);
    if (door) goThrough(door);
    else if (uiRef.current.npc) talkTo(uiRef.current.npc.id);
  };
  actions.current.toggleRide = () => {
    const m = motion.current!;
    if (!rideId || ridingRef.current) return;
    if (m.driving) {
      // Can't hop out onto a roof.
      if (!isOpen(map, m.rideX, m.rideY)) return;
      m.driving = false;
      sim.current.vx = sim.current.vy = 0;
      m.x = m.rideX;
      m.y = m.rideY;
    } else if (Math.hypot(m.x - m.rideX, m.y - m.rideY) <= RIDE_REACH) {
      m.driving = true;
      m.x = m.rideX;
      m.y = m.rideY;
    }
    sim.current.path = [];
  };

  /** Tap a spot (or a building) to walk or drive there; a building's door opens when you arrive. */
  const walkTo = (target: Cell, then: Door | null = null) => {
    if (ridingRef.current) return;
    const m = motion.current!;
    const flying = m.driving && flies;
    const free = (c: Cell) => c.x >= 0 && c.y >= 0 && c.x < map.cols && c.y < map.rows && (flying || !map.blocked.has(cellKey(c.x, c.y)));
    let goal: Cell | null = free(target) ? target : null;
    for (let r = 1; !goal && r < 4; r++) {
      for (let dx = -r; dx <= r && !goal; dx++) for (let dy = -r; dy <= r && !goal; dy++) if (free({ x: target.x + dx, y: target.y + dy })) goal = { x: target.x + dx, y: target.y + dy };
    }
    const from = { x: Math.floor(m.driving ? m.rideX : m.x), y: Math.floor(m.driving ? m.rideY : m.y) };
    const path = goal && findPath(from, goal, free);
    if (!path) return;
    sim.current.path = path;
    sim.current.then = then;
    if (!path.length && then) goThrough(then);
  };
  const walkRef = useRef(walkTo);
  walkRef.current = walkTo;

  /** Instantly jump to a spot on the map (the Home/Town HUD buttons); the camera catches up on its own. */
  const teleportTo = (cell: Cell) => {
    if (ridingRef.current) return;
    const m = motion.current!;
    sim.current.path = [];
    sim.current.then = null;
    sim.current.vx = sim.current.vy = 0;
    if (m.driving) {
      m.rideX = cell.x;
      m.rideY = cell.y;
    }
    m.x = cell.x;
    m.y = cell.y;
  };
  const teleportRef = useRef(teleportTo);
  teleportRef.current = teleportTo;

  // Each frame: move, point the camera, and update what the buttons offer.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const m = motion.current!;
      const s = sim.current;
      const k = held.current;
      // On the Ferris wheel you stay in your seat until the turn is over.
      const wheel = ridingRef.current;
      if (wheel && Date.now() >= wheel.until) getOffRef.current();
      if (wheel) {
        s.path = [];
        s.then = null;
        m.x = FERRIS.x + 0.5;
        m.y = FERRIS.base + 0.75;
      }
      const dx = wheel ? 0 : (k.right ? 1 : 0) - (k.left ? 1 : 0);
      const dy = wheel ? 0 : (k.down ? 1 : 0) - (k.up ? 1 : 0);
      if (dx || dy) {
        s.path = [];
        s.then = null;
      }
      const flying = m.driving && flies;
      const open = (x: number, y: number) => (flying ? x > 0.3 && y > 0.3 && x < map.cols - 0.3 && y < map.rows - 0.05 : isOpen(map, x, y));
      // Riding the delivery bike is faster than walking, for the length of the round.
      const walkSpeed = delivery.activeRef.current ? WALK_SPEED * DELIVERY_SPEED_MULT : WALK_SPEED;

      // Which way to go: the keys, or the next step of a tapped path.
      let wantX = dx;
      let wantY = dy;
      let arrived = false;
      if (!dx && !dy && s.path.length) {
        const next = s.path[0]!;
        const tx = next.x + 0.5 - (m.driving ? m.rideX : m.x);
        const ty = next.y + FEET - (m.driving ? m.rideY : m.y);
        const dist = Math.hypot(tx, ty);
        const step = (m.driving ? rideSpeed : walkSpeed) * dt;
        if (dist <= Math.max(step, 0.05)) {
          s.path.shift();
          if (m.driving) {
            m.rideX = next.x + 0.5;
            m.rideY = next.y + FEET;
          } else {
            m.x = next.x + 0.5;
            m.y = next.y + FEET;
          }
          arrived = !s.path.length;
        } else {
          wantX = tx / dist;
          wantY = ty / dist;
        }
      }
      const len = Math.hypot(wantX, wantY) || 1;
      let moving = false;
      if (m.driving) {
        // Rides speed up and coast to a stop instead of starting and stopping dead.
        const ease = Math.min(1, dt * (wantX || wantY ? 5 : 3));
        s.vx += ((wantX / len) * rideSpeed - s.vx) * ease;
        s.vy += ((wantY / len) * rideSpeed - s.vy) * ease;
        const nx = m.rideX + s.vx * dt;
        if (open(nx, m.rideY)) m.rideX = nx;
        else s.vx = 0;
        const ny = m.rideY + s.vy * dt;
        if (open(m.rideX, ny)) m.rideY = ny;
        else s.vy = 0;
        if (Math.abs(s.vx) > 0.3) m.rideFacing = s.vx > 0 ? 1 : -1;
        m.x = m.rideX;
        m.y = m.rideY;
        moving = Math.hypot(s.vx, s.vy) > 0.4;
      } else if (wantX || wantY) {
        const step = (walkSpeed * dt) / len;
        const nx = m.x + wantX * step;
        if (open(nx, m.y)) m.x = nx;
        const ny = m.y + wantY * step;
        if (open(m.x, ny)) m.y = ny;
        if (Math.abs(wantX) > 0.05) m.facing = wantX > 0 ? 1 : -1;
        moving = true;
      }
      if (arrived && s.then) {
        const door = s.then;
        s.then = null;
        goRef.current(door);
      }
      // A helicopter lifts off when you get in and settles when you get out.
      const targetAlt = flying ? HOVER_CELLS : 0;
      s.alt += (targetAlt - s.alt) * Math.min(1, dt * 4);
      if (Math.abs(targetAlt - s.alt) < 0.01) s.alt = targetAlt;

      deliveryTickRef.current(dt, m.x, m.y);

      // Camera: follow the pet, but don't show past the edges of town.
      const c = cellRef.current;
      const vw = view.current.w / c;
      const vh = view.current.h / c;
      const clampCam = (v: number, size: number, viewSize: number) => (size <= viewSize ? (size - viewSize) / 2 : Math.min(size - viewSize, Math.max(0, v)));
      const target = { x: clampCam(m.x - vw / 2, map.cols, vw), y: clampCam(m.y - vh / 2 - 0.5, map.rows, vh) };
      const cc = (cam.current ??= target);
      cc.x += (target.x - cc.x) * Math.min(1, dt * 5);
      cc.y += (target.y - cc.y) * Math.min(1, dt * 5);
      if (worldRef.current) worldRef.current.style.transform = `translate3d(${-cc.x * c}px, ${-cc.y * c}px, 0)`;
      if (minimapDotRef.current) {
        minimapDotRef.current.setAttribute('cx', String(m.x));
        minimapDotRef.current.setAttribute('cy', String(m.y));
      }
      if (minimapViewRef.current) {
        minimapViewRef.current.setAttribute('x', String(cc.x));
        minimapViewRef.current.setAttribute('y', String(cc.y));
        minimapViewRef.current.setAttribute('width', String(Math.min(vw, map.cols)));
        minimapViewRef.current.setAttribute('height', String(Math.min(vh, map.rows)));
      }

      const petSize = PET_CELLS * c;
      if (petRef.current) {
        petRef.current.style.left = `${m.x * c - petSize / 2}px`;
        petRef.current.style.top = `${m.y * c - petSize * 0.965}px`;
        petRef.current.style.zIndex = String(depth(m.y) + 1);
      }
      if (petFlipRef.current) petFlipRef.current.style.transform = m.facing < 0 ? 'scaleX(-1)' : '';
      if (bikeRef.current) {
        bikeRef.current.style.left = `${m.x * c - petSize * 0.65}px`;
        bikeRef.current.style.top = `${m.y * c - petSize * 0.6}px`;
        bikeRef.current.style.zIndex = String(depth(m.y));
      }
      const rideW = RIDE_CELLS * c;
      if (rideRef.current) {
        rideRef.current.style.left = `${m.rideX * c - rideW / 2}px`;
        rideRef.current.style.top = `${m.rideY * c - rideW * (2 / 3) - s.alt * c}px`;
        rideRef.current.style.zIndex = String(depth(m.rideY) + (s.alt > 0.05 ? 400 : 0));
      }
      if (rideFlipRef.current) {
        // In the air the nose dips the faster it goes.
        const tilt = s.alt > 0.05 ? (Math.min(rideSpeed, Math.hypot(s.vx, s.vy)) / rideSpeed) * 7 : 0;
        rideFlipRef.current.style.transform = `${m.rideFacing < 0 ? 'scaleX(-1) ' : ''}rotate(${tilt.toFixed(2)}deg)`;
      }
      if (shadowRef.current) {
        const up = s.alt / HOVER_CELLS;
        shadowRef.current.style.left = `${(m.rideX - SHADOW_CELLS / 2) * c}px`;
        shadowRef.current.style.top = `${(m.rideY - 0.2) * c}px`;
        shadowRef.current.style.opacity = String(0.22 - up * 0.08);
        shadowRef.current.style.transform = `scale(${1 - up * 0.3})`;
      }

      const door = wheel ? null : doorAt(map, m.x, m.y);
      const wall = Date.now();
      const npc = door || wheel || m.driving ? null : (NPCS.find((n) => {
        const at = npcAt(n, wall);
        return Math.hypot(at.x - m.x, at.y - m.y) < 1.3;
      }) ?? null);
      const next: Ui = {
        door,
        npc,
        nearRide: !!rideId && !m.driving && !wheel && Math.hypot(m.x - m.rideX, m.y - m.rideY) <= RIDE_REACH,
        driving: m.driving,
        moving,
        overRoof: m.driving && !isOpen(map, m.rideX, m.rideY),
      };
      if (!sameUi(next, uiRef.current)) {
        uiRef.current = next;
        setUi(next);
      }

      // Tell everyone in town where we are (or our ride): often while moving, right away when we
      // stop, turn or hop in/out, and every couple of seconds anyway.
      const riding = m.driving ? rideId : null;
      const facing = m.driving ? m.rideFacing : m.facing;
      const seat = wheel?.seat ?? null;
      const p = sent.current;
      const moved = Math.abs(p.x - m.x) > 0.02 || Math.abs(p.y - m.y) > 0.02 || Math.abs(p.alt - s.alt) > 0.05;
      if ((moved && now - p.at >= 100) || moving !== p.moving || facing !== p.facing || riding !== p.ride || seat !== p.seat || now - p.at >= 2000) {
        const t = tell.current;
        t.move({ area: STREET_AREA, petId: t.petId, x: m.x, y: m.y, facing, moving, rideId: riding, alt: Math.round(s.alt * 100) / 100, seat });
        Object.assign(p, { x: m.x, y: m.y, facing, moving, ride: riding, alt: s.alt, seat, at: now });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [map, rideSpeed, rideId, flies]);

  useTownKeys(held, actions, !parkingOpen && !cardPlayer && !open);

  // A ride swapped at the parking spot shows up right there.
  const shownRide = useRef(rideId);
  useEffect(() => {
    if (shownRide.current === rideId) return;
    shownRide.current = rideId;
    const m = motion.current!;
    m.driving = false;
    sim.current.vx = sim.current.vy = 0;
    sim.current.alt = 0;
    m.rideX = map.parking.x;
    m.rideY = map.parking.y;
  }, [rideId, map]);

  const onMapPointer = (e: PointerEvent) => {
    const rect = worldRef.current?.getBoundingClientRect();
    if (!rect) return;
    walkRef.current({ x: Math.floor((e.clientX - rect.left) / cell), y: Math.floor((e.clientY - rect.top) / cell) });
  };

  const hint = riding
    ? 'Enjoy the view! You hop off when the wheel comes back around.'
    : ui.overRoof
      ? 'Fly over a street or the grass to land.'
      : ui.driving
        ? 'Drive up to a door to go in.'
        : ride
          ? `Walk to your ${ride.name} to hop in, or up to a door to go in.`
          : 'Walk up to a door to go in. Rides are sold at the Ride Shop.';
  const showRideButton = !riding && !!ride && (ui.driving ? !ui.overRoof : ui.nearRide);
  const doorById = (id: string | undefined) => (id ? map.doors.find((d) => d.id === id) : undefined);
  const m0 = motion.current;
  const meOnWheel = useMemo(
    () => (riding ? { seat: riding.seat, name: null, pet: { speciesId: pet.speciesId, colorId: pet.colorId, outfit: pet.outfit } } : null),
    [riding, pet.speciesId, pet.colorId, pet.outfit],
  );
  const pickPlayer = (id: string) => {
    setCardFor(id);
    // Someone who signed up after the list loaded.
    if (!players.data?.some((p) => p.id === id)) void players.refetch();
  };
  const homeSpot = map.homeSpot;

  return (
    <div className="town">
      <section className="page-head town__head">
        <div>
          <h1>Town {season && <SeasonBadge season={season} />}</h1>
          <p>Walk or drive down any street to the shops, the clinic, the park and everyone's homes in the neighborhood.</p>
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

      <div className={`tmap ${season ? `tmap--${season}` : ''}`} ref={sceneRef}>
        {season && <SeasonSky season={season} />}
        <div className="tmap__quicklinks">
          <button
            type="button"
            className="tmap__quicklink"
            aria-label="Teleport to town"
            data-tip="Teleport to town" data-tip-pos="bottom"
            onClick={() => teleportRef.current(map.parkCenter)}
          >
            <span className="nav-pill__icon">
              <TownIcon size={22} />
            </span>
          </button>
          {homeSpot && (
            <button
              type="button"
              className="tmap__quicklink"
              aria-label="Teleport home"
              data-tip="Teleport home" data-tip-pos="bottom"
              onClick={() => teleportRef.current({ x: homeSpot.x + 0.5, y: homeSpot.y + 0.75 })}
            >
              <span className="nav-pill__icon">
                <HomeIcon size={22} />
              </span>
            </button>
          )}
          <button type="button" className="tmap__quicklink" aria-label="Bag" data-tip="Bag" data-tip-pos="bottom" onClick={() => setBagOpen(true)}>
            <span className="nav-pill__icon">
              <BagIcon size={22} />
            </span>
          </button>
          <button type="button" className="tmap__quicklink" aria-label="Daily challenges" data-tip="Daily challenges" data-tip-pos="bottom" onClick={() => setChallengesOpen(true)}>
            <span className="nav-pill__icon">
              <TrophyIcon size={22} />
              {challengesLeft > 0 && <span className="nav-badge">{challengesLeft > 9 ? '9+' : challengesLeft}</span>}
            </span>
          </button>
        </div>
        <svg className="tmap__minimap" viewBox={`0 0 ${map.cols} ${map.rows}`} preserveAspectRatio="none" aria-hidden>
          {minimapBg}
          <rect ref={minimapViewRef} className="tmap__minimap-view" width={0} height={0} />
          <circle ref={minimapDotRef} className="tmap__minimap-dot" r={Math.max(1.4, map.rows / 24)} />
        </svg>
        <div className="tmap__pet-status card">
          <strong className="tmap__pet-status-name">{pet.name}</strong>
          {STAT_KEYS.map((key) => (
            <StatBar key={key} stat={key} value={petStats[key]} compact />
          ))}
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
        <div className="tmap__world" ref={worldRef} style={{ width: map.cols * cell, height: map.rows * cell }} onPointerDown={onMapPointer}>
          {map.sidewalks.map((r, i) => (
            <div key={`w${i}`} className="tmap__walk" style={{ left: r.x * cell, top: r.y * cell, width: r.w * cell, height: r.h * cell }} />
          ))}
          {map.sand.map((r, i) => (
            <div key={`s${i}`} className="tmap__sand" style={{ left: r.x * cell, top: r.y * cell, width: r.w * cell + 1, height: r.h * cell }} />
          ))}
          {map.water.map((r, i) => (
            <div key={`a${i}`} className="tmap__water" style={{ left: r.x * cell, top: r.y * cell, width: r.w * cell + 1, height: r.h * cell }} />
          ))}
          {map.paths.map((r, i) => (
            <div key={`p${i}`} className="tmap__path" style={{ left: r.x * cell, top: r.y * cell, width: r.w * cell, height: r.h * cell }} />
          ))}
          {map.roads.map((r, i) => (
            <div key={`r${i}`} className={`tmap__road tmap__road--${r.dir}`} style={{ left: r.x * cell, top: r.y * cell, width: r.w * cell, height: r.h * cell }} />
          ))}
          {map.labels.map((l) => (
            <span key={l.key} className={l.kind === 'home' ? 'tmap__home-name' : 'tmap__street-name'} style={{ left: l.x * cell, top: l.y * cell }}>
              {l.text}
            </span>
          ))}
          {map.sprites.map((sp) => {
            const src = art(sp.art);
            const door = doorById(sp.doorId);
            if (!src) return null;
            return (
              <img
                key={sp.key}
                className={`tmap__sprite ${door ? 'is-door' : ''} ${PLANTS.has(sp.art) ? 'tmap__sprite--plant' : ''}`}
                src={src}
                alt=""
                draggable={false}
                style={{ left: sp.x * cell, top: sp.base * cell, width: sp.w * cell, zIndex: depth(sp.base) - 2 }}
                onPointerDown={(e) => {
                  if (!door) return;
                  e.stopPropagation();
                  const c = door.cells.at(-1)!;
                  walkRef.current(c, door);
                }}
              />
            );
          })}
          {ui.door && (
            <span className="town__marker tmap__marker" style={{ left: (ui.door.cells.at(-1)!.x) * cell - 18 + (ui.door.cells.length > 1 ? 0 : cell / 2), top: (ui.door.cells[0]!.y - 1.3) * cell, zIndex: 900 }} aria-hidden>
              <ArrowIcon size={36} />
            </span>
          )}
          {delivery.hud.active && delivery.hud.targetId && (() => {
            const targetDoor = doorById(delivery.hud.targetId);
            const c = targetDoor?.cells.at(-1);
            if (!c) return null;
            return (
              <span className="tmap__marker tmap__marker--delivery" style={{ left: c.x * cell + cell / 2 - 11, top: (c.y - 2) * cell, zIndex: 900 }} aria-hidden>
                <span className="delivery__target-dot" style={{ background: delivery.hud.topping?.color }} />
              </span>
            );
          })()}

          <FerrisWheel cell={cell} store={chat.walkers} meId={meId} me={meOnWheel} />
          <ParkStanding players={players.data ?? []} store={chat.walkers} spots={map.parkSpots} cell={cell} friendIds={friendIds} onPick={pickPlayer} />
          <TownNpcs cell={cell} saying={saying} onTalk={talkTo} />
          <StreetWalkers store={chat.walkers} meId={meId} cell={cell} bubbles={chat.bubbles} friendIds={friendIds} onPick={pickPlayer} />

          {!ui.driving && !riding && delivery.hud.active && art('place-pizza-bike') && (
            <img
              className="tmap__delivery-bike"
              ref={bikeRef}
              src={art('place-pizza-bike')}
              alt=""
              draggable={false}
              style={{ width: PET_CELLS * cell * 1.4, left: m0.x * cell - PET_CELLS * cell * 0.65, top: m0.y * cell - PET_CELLS * cell * 0.6 }}
            />
          )}
          {!ui.driving && !riding && (
            <div className="tmap__me" ref={petRef} style={{ width: PET_CELLS * cell, left: m0.x * cell - (PET_CELLS * cell) / 2, top: m0.y * cell - PET_CELLS * cell * 0.965 }}>
              <div ref={petFlipRef}>
                <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose={ui.moving ? 'walk' : 'idle'} sick={pet.sick} size={PET_CELLS * cell} />
              </div>
            </div>
          )}
          {rideId && flies && <div className="tmap__shadow" ref={shadowRef} style={{ width: SHADOW_CELLS * cell, height: 0.5 * cell }} />}
          {rideId && (
            <div
              className={`town__ride tmap__ride ${ui.driving && ui.moving ? 'is-moving' : ''} ${ui.driving && flies ? 'is-flying' : ''}`}
              ref={rideRef}
              style={{ width: RIDE_CELLS * cell, left: m0.rideX * cell - (RIDE_CELLS * cell) / 2, top: m0.rideY * cell - RIDE_CELLS * cell * (2 / 3) }}
            >
              <div ref={rideFlipRef}>
                <RideAvatar vehicleId={rideId} pet={ui.driving ? pet : null} width={RIDE_CELLS * cell} running={ui.driving} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="town__controls">
        <div className="town__pads tmap__pads">
          <HoldButton side="up" held={held} />
          <HoldButton side="left" held={held} />
          <HoldButton side="down" held={held} />
          <HoldButton side="right" held={held} />
        </div>
        <div className="town__actions" aria-live="polite">
          {riding && (
            <button className="btn btn--sun" onClick={getOff}>
              Get off the Ferris wheel
            </button>
          )}
          {!riding && ui.door && (
            <button className="btn btn--sun" onClick={() => actions.current.goIn()}>
              {ui.door.action}
            </button>
          )}
          {!riding && !ui.door && ui.npc && (
            <button className="btn btn--sun" onClick={() => talkTo(ui.npc!.id)}>
              Say hi to {ui.npc.name}
            </button>
          )}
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
          {(riding || (!ui.door && !ui.npc && !showRideButton)) && <span className="town__hint">{hint}</span>}
        </div>
      </div>
      <p className="muted town__keys">Keyboard: arrow keys (or WASD) to move, Space to go in or say hi, E to get in or out of your ride. Or tap where you want to go.</p>
      {roundKey && open !== 'easel' && (
        <div className="place__bar">
          <button className="btn btn--sun" onClick={() => setOpen('easel')}>
            {paintPhase === 'painting' ? 'Back to your painting!' : paintPhase === 'voting' ? 'Time to vote!' : 'See who won the painting round'}
          </button>
        </div>
      )}
      <ChatPanel chat={chat} meId={meId} />
      {open === 'friends' && (
        <Modal title="Friend board" onClose={() => setOpen(null)}>
          <FriendsPanel />
        </Modal>
      )}
      {open === 'easel' && (
        <Modal wide title="The easel" onClose={() => setOpen(null)}>
          <PaintEasel studio={studio} meId={meId} />
        </Modal>
      )}
      {parkingOpen && (
        <Modal wide title="Your parking spot" onClose={() => setParkingOpen(false)}>
          <p className="muted">Pick which ride waits here. Want your own garage? Bigger homes at the Real Estate Office have one.</p>
          <RideChooser petId={pet.id} onChosen={() => setParkingOpen(false)} />
        </Modal>
      )}
      {bagOpen && (
        <Modal wide title="Your bag" onClose={() => setBagOpen(false)}>
          <BagContents onNavigate={() => setBagOpen(false)} />
        </Modal>
      )}
      {challengesOpen && (
        <Modal wide title="Daily challenges" onClose={() => setChallengesOpen(false)}>
          <ChallengesContents />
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

type Direction = 'left' | 'right' | 'up' | 'down';
type Held = MutableRefObject<Record<Direction, boolean>>;
type Actions = MutableRefObject<{ goIn: () => void; toggleRide: () => void }>;

const PAD_LABELS: Record<Direction, string> = { left: 'Go left', right: 'Go right', up: 'Go up', down: 'Go down' };

/** Walk/drive button: moves while it's held down (mouse or finger). */
function HoldButton({ side, held }: { side: Direction; held: Held }) {
  const set = (on: boolean) => {
    held.current[side] = on;
  };
  return (
    <button
      className={`btn btn--plain town-pad town-pad--${side}`}
      aria-label={PAD_LABELS[side]}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <ArrowIcon size={34} />
    </button>
  );
}

const KEY_DIRS: Record<string, Direction> = {
  ArrowLeft: 'left',
  a: 'left',
  A: 'left',
  ArrowRight: 'right',
  d: 'right',
  D: 'right',
  ArrowUp: 'up',
  w: 'up',
  W: 'up',
  ArrowDown: 'down',
  s: 'down',
  S: 'down',
};

/** Arrow keys (or WASD) to move, Space/Enter to go in, E to get in or out of your ride. */
function useTownKeys(held: Held, actions: Actions, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const ignore = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return true;
      const el = e.target as HTMLElement | null;
      return !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
    };
    const onButton = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('button, a');
    const down = (e: KeyboardEvent) => {
      if (ignore(e)) return;
      const dir = KEY_DIRS[e.key];
      if (dir) {
        held.current[dir] = true;
        e.preventDefault();
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        // A focused button already handles its own Space/Enter.
        if (onButton(e)) return;
        e.preventDefault();
        if (!e.repeat) actions.current.goIn();
      } else if ((e.key === 'e' || e.key === 'E') && !e.repeat) {
        actions.current.toggleRide();
      }
    };
    const up = (e: KeyboardEvent) => {
      const dir = KEY_DIRS[e.key];
      if (dir) held.current[dir] = false;
    };
    const release = () => {
      held.current.left = held.current.right = held.current.up = held.current.down = false;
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
  }, [held, actions, enabled]);
}
