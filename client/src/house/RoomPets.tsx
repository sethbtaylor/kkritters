// Pets living in a room. Each pet runs a small behavior loop: idle for a while, stroll
// somewhere (walking around furniture), or go use a piece of furniture (nap on a bed, sit on
// the sofa, watch the fish...). Durations are random and the same thing is never picked twice
// in a row, so it doesn't feel repetitive. Purely visual; real stat changes come from the server.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { footprintOf, type FurnitureItem, type Mood, type PetDTO, type PlacementDTO, type RoomType } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { useManifest } from '../art/manifest.ts';
import { PetAvatar, type PetPose } from '../art/PetAvatar.tsx';
import { spotKey } from './RoomView.tsx';

export type EmoteKind = 'heart' | 'note' | 'sparkle' | 'zzz' | 'bang' | 'question' | 'drop';

/** Something the player asked a pet to do (after the server confirmed it). */
export interface PetCommand {
  id: number;
  petId: string;
  pose: PetPose;
  /** Furniture to walk to first (spot key), if any. */
  spot?: string;
  emote?: EmoteKind;
}

interface Cell {
  x: number;
  y: number;
}

interface Activity {
  key: string;
  pose: PetPose;
  duration: number;
  emote?: EmoteKind;
  /** Keep showing the emote now and then (e.g. Zzz while napping). */
  repeatEmote?: boolean;
  /** Sit/lie on top of the furniture at this spot instead of standing next to it. */
  perch?: { cx: number; cy: number; z: number };
  /** Where the pet climbed up from, so it hops back down there. */
  hopOff?: { cx: number; cy: number };
  /** Turn to face this x position. */
  faceX?: number;
}

interface Sim {
  id: string;
  cx: number; // feet position, in cells
  cy: number;
  facing: 1 | -1;
  pose: PetPose;
  path: Cell[];
  pending: Activity | null;
  activity: Activity | null;
  until: number;
  lastKey: string;
  emote: { kind: EmoteKind; until: number } | null;
  nextEmoteAt: number;
  dragging?: boolean;
}

interface Spot {
  key: string;
  item: FurnitureItem;
  placement: PlacementDTO;
  pose: PetPose;
  on: boolean;
  weight: number;
  duration: [number, number];
  emote?: EmoteKind;
}

const WALK_SPEED = 1.5; // cells per second
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pickWeighted = <T,>(options: { w: number; v: T }[]): T | undefined => {
  const total = options.reduce((s, o) => s + Math.max(0, o.w), 0);
  let r = Math.random() * total;
  for (const o of options) {
    r -= Math.max(0, o.w);
    if (r <= 0) return o.v;
  }
  return options[options.length - 1]?.v;
};
const cellFeet = (c: Cell) => ({ cx: c.x + 0.5, cy: c.y + 0.82 });

/** How long each command-driven action lasts, in seconds. */
const COMMAND_SECONDS: Partial<Record<PetPose, number>> = { nap: 20, eat: 5, play: 7, sit: 10, watch: 8, scratch: 6, read: 9, cuddle: 2.6, hop: 1.4 };

interface Props {
  pets: PetDTO[];
  type: RoomType;
  placements: PlacementDTO[];
  cell: number;
  selectedPetId: string | null;
  command: PetCommand | null;
  onPetClick: (petId: string) => void;
  /** Lets the owner drag a pet onto a room tab. Leave out for read-only views (visiting). */
  onMoveToRoom?: (petId: string, roomTypeId: string) => void;
  /** Something to float over a pet, e.g. an egg when a farm animal has one ready. */
  badgeOf?: (petId: string) => ReactNode;
}

export function RoomPets({ pets, type, placements, cell, selectedPetId, command, onPetClick, onMoveToRoom, badgeOf }: Props) {
  const catalog = useCatalogLookup();
  const { data: manifest } = useManifest();
  const sims = useRef(new Map<string, Sim>());
  const [, setFrame] = useState(0);
  const drag = useRef<{ id: string; pointerId: number; moved: boolean; startX: number; startY: number } | null>(null);

  // ---- the room as a walkable grid ----
  const world = useMemo(() => {
    const blocked = new Set<string>();
    const spots: Spot[] = [];
    for (const p of placements) {
      const item = catalog?.item(p.itemId);
      if (item?.category !== 'furniture' || item.placement === 'wall') continue;
      const { w, h } = footprintOf(item, p.rotation);
      if (item.placement === 'floor') {
        for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) blocked.add(`${p.x + dx}:${p.y + dy}`);
      }
      spots.push(spotFor(item, p));
    }
    const free: Cell[] = [];
    for (let y = 0; y < type.floorRows; y++) {
      for (let x = 0; x < type.cols; x++) if (!blocked.has(`${x}:${y}`)) free.push({ x, y });
    }
    return { blocked, spots, free };
  }, [placements, catalog, type]);

  const isFree = (c: Cell) =>
    c.x >= 0 && c.y >= 0 && c.x < type.cols && c.y < type.floorRows && !world.blocked.has(`${c.x}:${c.y}`);

  /** Breadth-first search over free cells. Returns the cells to walk through (excluding start). */
  const pathTo = (from: Cell, to: Cell): Cell[] | null => {
    const key = (c: Cell) => `${c.x}:${c.y}`;
    const prev = new Map<string, Cell | null>([[key(from), null]]);
    const queue = [from];
    while (queue.length) {
      const c = queue.shift()!;
      if (c.x === to.x && c.y === to.y) {
        const path: Cell[] = [];
        for (let n: Cell | null = c; n && key(n) !== key(from); n = prev.get(key(n)) ?? null) path.unshift(n);
        return path;
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: c.x + dx, y: c.y + dy };
        if (!prev.has(key(n)) && isFree(n)) {
          prev.set(key(n), c);
          queue.push(n);
        }
      }
    }
    return null;
  };

  const currentCell = (s: Sim): Cell => {
    const c = { x: Math.floor(s.cx), y: Math.floor(s.cy) };
    if (isFree(c)) return c;
    // Standing somewhere blocked (just hopped off a bed, or furniture moved): nearest free cell.
    let best = world.free[0] ?? { x: 0, y: 0 };
    let bestD = Infinity;
    for (const f of world.free) {
      const d = Math.abs(f.x - c.x) + Math.abs(f.y - c.y);
      if (d < bestD) [best, bestD] = [f, d];
    }
    return best;
  };

  /** Free cells next to a spot, nearest first (in front of it preferred). */
  const approachCells = (spot: Spot): Cell[] => {
    const { x, y } = spot.placement;
    const { w, h } = footprintOf(spot.item, spot.placement.rotation);
    if (spot.item.placement === 'rug') return [{ x: x + Math.floor(w / 2), y: y + Math.floor(h / 2) }].filter(isFree);
    const cells: Cell[] = [];
    for (let i = 0; i < w; i++) cells.push({ x: x + i, y: y + h });
    for (let j = h - 1; j >= 0; j--) cells.push({ x: x - 1, y: y + j }, { x: x + w, y: y + j });
    for (let i = 0; i < w; i++) cells.push({ x: x + i, y: y - 1 });
    return cells.filter(isFree);
  };

  /** Starts walking toward a spot; the activity begins on arrival. Returns false if unreachable. */
  const goTo = (s: Sim, spot: Spot, activity: Omit<Activity, 'perch' | 'faceX'>, now: number) => {
    const start = currentCell(s);
    for (const target of approachCells(spot)) {
      const path = pathTo(start, target);
      if (!path) continue;
      const { x, y } = spot.placement;
      const { w, h } = footprintOf(spot.item, spot.placement.rotation);
      const centerX = x + w / 2;
      // Where the seat or mattress is depends on the art, so the manifest says (perchY).
      const perchY = manifest?.items[spot.item.id]?.perchY ?? (spot.pose === 'nap' ? 0.6 : 0.8);
      const perch =
        spot.on && spot.item.placement !== 'rug'
          ? { cx: centerX, cy: y + h * perchY, z: 10 + (y + h) * 2 + 1 }
          : undefined;
      s.path = path;
      s.pending = { ...activity, perch, faceX: centerX };
      s.activity = null;
      s.until = now + 60_000;
      // If the pet is already at an approach cell, there is no path tick to consume the
      // pending action. Start it now instead of leaving the pet idle until timeout.
      if (path.length === 0) {
        const pending = s.pending;
        s.pending = null;
        if (pending.perch) {
          pending.hopOff = { cx: s.cx, cy: s.cy };
          s.cx = pending.perch.cx;
          s.cy = pending.perch.cy;
        }
        startActivity(s, pending, now);
      }
      return true;
    }
    return false;
  };

  const startActivity = (s: Sim, a: Activity, now: number) => {
    s.activity = a;
    s.pose = a.pose;
    s.until = now + a.duration * 1000;
    s.lastKey = a.key;
    if (a.faceX !== undefined && Math.abs(a.faceX - s.cx) > 0.05) s.facing = a.faceX > s.cx ? 1 : -1;
    if (a.emote) {
      s.emote = { kind: a.emote, until: now + 2600 };
      s.nextEmoteAt = now + rand(4000, 7000);
    }
  };

  const chooseNext = (s: Sim, pet: PetDTO, now: number) => {
    const mood: Mood = pet.mood;
    const tired = mood === 'sick' || pet.stats.health < 45;
    type Choice = { kind: 'idle' } | { kind: 'wander' } | { kind: 'hop' } | { kind: 'spot'; spot: Spot };
    const options: { w: number; v: Choice }[] = [
      { w: 2.4 + (mood === 'sad' ? 2 : 0) + (mood === 'sick' ? 3 : 0) - (mood === 'happy' ? 0.6 : 0), v: { kind: 'idle' } },
      { w: (2.4 + (mood === 'happy' ? 1 : 0)) * (mood === 'sick' ? 0.3 : 1), v: { kind: 'wander' } },
      { w: mood === 'happy' ? 0.8 : 0, v: { kind: 'hop' } },
      ...world.spots
        .filter((spot) => spot.key !== s.lastKey)
        .map((spot) => ({ w: spot.weight * (spot.pose === 'nap' && tired ? 4 : 1), v: { kind: 'spot' as const, spot } })),
    ];
    const choice = pickWeighted(options.filter((o) => !(o.v.kind === s.lastKey)));
    if (!choice) return;

    if (choice.kind === 'spot') {
      const { spot } = choice;
      if (goTo(s, spot, { key: spot.key, pose: spot.pose, duration: rand(...spot.duration), emote: spot.emote, repeatEmote: spot.pose === 'nap' }, now)) return;
    }
    if (choice.kind === 'wander') {
      const start = currentCell(s);
      const near = world.free.filter((c) => {
        const d = Math.abs(c.x - start.x) + Math.abs(c.y - start.y);
        return d >= 2 && d <= 6;
      });
      for (let tries = 0; tries < 6 && near.length; tries++) {
        const target = near[Math.floor(Math.random() * near.length)]!;
        const path = pathTo(start, target);
        if (path?.length) {
          s.path = path;
          s.pending = { key: 'wander', pose: 'idle', duration: rand(1.5, 4) };
          s.activity = null;
          s.lastKey = 'wander';
          return;
        }
      }
    }
    if (choice.kind === 'hop') {
      startActivity(s, { key: 'hop', pose: 'hop', duration: 1.6, emote: Math.random() < 0.5 ? 'note' : 'heart' }, now);
      return;
    }
    // Idle (also the fallback): stand around, maybe show a little feeling.
    const long = mood === 'sad' || mood === 'sick';
    const feelings: Record<Mood, EmoteKind[]> = {
      happy: ['heart', 'note', 'sparkle'],
      okay: ['note', 'question', 'sparkle'],
      sad: ['drop', 'question'],
      sick: ['drop', 'zzz'],
    };
    const emote = Math.random() < 0.35 ? feelings[mood][Math.floor(Math.random() * feelings[mood].length)] : undefined;
    startActivity(s, { key: 'idle', pose: 'idle', duration: long ? rand(8, 16) : rand(4, 11), emote }, now);
  };

  // ---- keep one sim per pet ----
  useEffect(() => {
    const now = performance.now();
    for (const pet of pets) {
      if (sims.current.has(pet.id)) continue;
      const start = world.free[Math.floor(Math.random() * world.free.length)] ?? { x: 0, y: type.floorRows - 1 };
      const sim: Sim = {
        id: pet.id,
        ...cellFeet(start),
        facing: Math.random() < 0.5 ? 1 : -1,
        pose: 'idle',
        path: [],
        pending: null,
        activity: null,
        until: now + rand(500, 2500),
        lastKey: '',
        emote: null,
        nextEmoteAt: now + rand(3000, 8000),
      };
      sims.current.set(pet.id, sim);
    }
    for (const id of sims.current.keys()) if (!pets.some((p) => p.id === id)) sims.current.delete(id);
  }, [pets, world, type]);

  // ---- commands from the player ----
  const lastCommand = useRef(0);
  useEffect(() => {
    if (!command || command.id === lastCommand.current) return;
    lastCommand.current = command.id;
    const s = sims.current.get(command.petId);
    if (!s) return;
    const now = performance.now();
    const duration = COMMAND_SECONDS[command.pose] ?? 6;
    const activity = { key: `cmd:${command.id}`, pose: command.pose, duration, emote: command.emote, repeatEmote: command.pose === 'nap' };
    const spot = command.spot ? world.spots.find((sp) => sp.key === command.spot) : undefined;
    // Hop down off the sofa/bed first, so the walk starts in front of it rather than behind.
    if (!s.path.length && s.activity?.hopOff) Object.assign(s, s.activity.hopOff);
    s.path = [];
    s.pending = null;
    if (!(spot && goTo(s, spot, activity, now))) startActivity(s, activity, now);
  }, [command, world]);

  // ---- animation loop ----
  const latest = useRef({ pets, chooseNext, startActivity });
  latest.current = { pets, chooseNext, startActivity };
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      for (const s of sims.current.values()) {
        if (s.dragging) continue;
        const pet = latest.current.pets.find((p) => p.id === s.id);
        if (!pet) continue;
        if (s.path.length) {
          const next = cellFeet(s.path[0]!);
          const dx = next.cx - s.cx;
          const dy = next.cy - s.cy;
          const dist = Math.hypot(dx, dy);
          const step = WALK_SPEED * dt;
          s.pose = 'walk';
          if (Math.abs(dx) > 0.01) s.facing = dx > 0 ? 1 : -1;
          if (dist <= step) {
            s.cx = next.cx;
            s.cy = next.cy;
            s.path.shift();
            if (!s.path.length && s.pending) {
              const a = s.pending;
              s.pending = null;
              if (a.perch) {
                a.hopOff = { cx: s.cx, cy: s.cy };
                s.cx = a.perch.cx;
                s.cy = a.perch.cy;
              }
              latest.current.startActivity(s, a, now);
            }
          } else {
            s.cx += (dx / dist) * step;
            s.cy += (dy / dist) * step;
          }
        } else if (now >= s.until) {
          // Hop back down beside the furniture.
          if (s.activity?.hopOff) Object.assign(s, s.activity.hopOff);
          s.activity = null;
          latest.current.chooseNext(s, pet, now);
        } else if (s.activity?.repeatEmote && s.activity.emote && now >= s.nextEmoteAt) {
          s.emote = { kind: s.activity.emote, until: now + 2200 };
          s.nextEmoteAt = now + rand(3500, 6000);
        }
        if (s.emote && now >= s.emote.until) s.emote = null;
      }
      setFrame((f) => (f + 1) % 1_000_000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const size = Math.round(cell * 1.7);
  return (
    <>
      {pets.map((pet) => {
        const s = sims.current.get(pet.id);
        if (!s) return null;
        const perched = !s.path.length && s.activity?.perch;
        // Whole numbers only: a fractional z-index is invalid CSS and drops the pet behind all furniture.
        const z = perched ? s.activity!.perch!.z : 10 + (Math.floor(s.cy) + 1) * 2 + 1;
        const feetY = (type.wallRows + s.cy) * cell;
        const left = Math.max(0, Math.min(type.cols * cell - size, s.cx * cell - size / 2));
        const selected = pet.id === selectedPetId;
        return (
          <button
            key={pet.id}
            className={`room-pet ${selected ? 'is-selected' : ''}`}
            style={{ left, top: feetY - size * 0.965, width: size, height: size, zIndex: z }}
            // Mouse/touch clicks are handled when the drag ends; keyboard presses (detail 0) and
            // read-only views (no dragging) use the plain click.
            onClick={(e) => {
              if (!onMoveToRoom || e.detail === 0) onPetClick(pet.id);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!onMoveToRoom) return;
              e.preventDefault();
              drag.current = { id: pet.id, pointerId: e.pointerId, moved: false, startX: e.clientX, startY: e.clientY };
              s.dragging = true;
              const room = e.currentTarget.parentElement;
              if (!room) return;
              const pointerId = e.pointerId;
              const move = (event: globalThis.PointerEvent) => {
                const activeDrag = drag.current;
                if (!activeDrag || activeDrag.id !== pet.id || activeDrag.pointerId !== pointerId) return;
                if (Math.hypot(event.clientX - activeDrag.startX, event.clientY - activeDrag.startY) > 6) activeDrag.moved = true;
                const rect = room.getBoundingClientRect();
                if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
                const nx = Math.max(0.15, Math.min(type.cols - 0.15, (event.clientX - rect.left) / cell));
                const ny = Math.max(0.15, Math.min(type.floorRows - 0.15, (event.clientY - rect.top) / cell - type.wallRows));
                s.cx = nx; s.cy = ny; s.path = []; s.pending = null; s.activity = null;
              };
              const finish = (event: globalThis.PointerEvent) => {
                const activeDrag = drag.current;
                if (!activeDrag || activeDrag.id !== pet.id || activeDrag.pointerId !== pointerId) return;
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', finish);
                window.removeEventListener('pointercancel', cancel);
                const targetRoom = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-room-drop]')?.dataset.roomDrop;
                const moved = activeDrag.moved;
                drag.current = null; s.dragging = false;
                if (targetRoom && targetRoom !== type.id) onMoveToRoom(pet.id, targetRoom);
                else if (moved) s.until = performance.now() + 1200;
                else onPetClick(pet.id);
              };
              const cancel = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', finish);
                window.removeEventListener('pointercancel', cancel);
                drag.current = null; s.dragging = false;
              };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', finish);
              window.addEventListener('pointercancel', cancel);
            }}
            aria-label={pet.name}
          >
            {selected && <span className="room-pet__marker" aria-hidden />}
            {badgeOf?.(pet.id)}
            {s.emote && <Emote kind={s.emote.kind} />}
            <span className="room-pet__flip" style={{ transform: s.facing < 0 ? 'scaleX(-1)' : undefined }}>
              <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose={s.pose} sick={pet.sick} size={size} />
            </span>
            <span className="room-pet__name">{pet.name}</span>
          </button>
        );
      })}
    </>
  );
}

/** What a pet can do with a placed piece of furniture, and how often it wants to. */
function spotFor(item: FurnitureItem, placement: PlacementDTO): Spot {
  const base = { key: spotKey(placement), item, placement };
  if (item.restEffects) return { ...base, pose: 'nap', on: true, weight: 1, duration: [14, 26], emote: 'zzz' };
  if (item.placement === 'rug') return { ...base, pose: 'sit', on: true, weight: 0.5, duration: [5, 10] };
  const activity = item.activity;
  if (activity?.kind === 'feed') return { ...base, pose: 'eat', on: false, weight: 0.7, duration: [4, 6], emote: 'heart' };
  if (activity?.kind === 'play') return { ...base, pose: 'play', on: false, weight: 0.9, duration: [5, 8], emote: 'note' };
  if (activity?.kind === 'boost') {
    const on = activity.pose === 'sit';
    const emotes: Record<string, EmoteKind> = { sit: 'heart', watch: 'bang', scratch: 'sparkle', read: 'question' };
    return { ...base, pose: activity.pose, on, weight: 1, duration: on ? [8, 14] : [5, 10], emote: emotes[activity.pose] };
  }
  return { ...base, pose: 'sniff', on: false, weight: 0.35, duration: [2, 4], emote: Math.random() < 0.3 ? 'question' : undefined };
}

export function Emote({ kind }: { kind: EmoteKind }) {
  const icon = {
    heart: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
        <path d="M12 20s-8-4.7-8-10.4A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.6C20 15.3 12 20 12 20z" fill="#F15BB5" stroke="#2a2350" strokeWidth="2" />
      </svg>
    ),
    note: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
        <path d="M9 18V6l10-2v12" fill="none" stroke="#2a2350" strokeWidth="2.4" strokeLinejoin="round" />
        <circle cx="7" cy="18" r="3" fill="#9B5DE5" stroke="#2a2350" strokeWidth="2" />
        <circle cx="17" cy="16" r="3" fill="#9B5DE5" stroke="#2a2350" strokeWidth="2" />
      </svg>
    ),
    sparkle: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
        <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" fill="#FFD23F" stroke="#2a2350" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    ),
    drop: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
        <path d="M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12z" fill="#5BC8F5" stroke="#2a2350" strokeWidth="2" />
      </svg>
    ),
    zzz: <span className="emote__text">Zz</span>,
    bang: <span className="emote__text">!</span>,
    question: <span className="emote__text">?</span>,
  }[kind];
  return <span className={`emote emote--${kind}`}>{icon}</span>;
}
