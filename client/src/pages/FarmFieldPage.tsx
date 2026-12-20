// The farm: a piece of land past the Farm Fields gate in Sunny Acres that your pet walks around,
// like the world map. It has a fixed garden area with row slots (make a row, plant it, water it
// every hour, harvest after three wet hours; a dry row just waits), and open land where you build
// pens and barns for Puffhens (they lay eggs) and decorations. More land can be bought: the fence
// moves out. Other players can walk in and look around (live, like the world map); only the
// owner changes anything. The server keeps every rule (services/farmField.ts); this page draws it.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import {
  FARM_CELL as C,
  FARM_GATE,
  FARM_SPAWN,
  farmArea,
  farmPlacementProblem,
  gardenRect,
  gardenSlotRect,
  type FarmBuildingDTO,
  type FarmFieldDTO,
  type FarmRowDTO,
  type PetDTO,
} from '@kk/shared';
import { ApiError } from '../api/client.ts';
import { useBuy, useCatalogLookup, useFarmAction, useFarmField, useInventory, useMe, usePets, type FarmAction } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BackIcon } from '../components/Icons.tsx';
import { Modal } from '../components/Modal.tsx';
import { useToast } from '../components/Toast.tsx';
import { Coins, ErrorBox, Loading } from '../components/ui.tsx';
import { BUILD_ART, buildingLayers, hFence, meadowLayers, Plant, sprite, svgLayer, toPx, vFence, yardOf, type Layer, type Px } from '../farm/FarmArt.tsx';
import { useLeaveAreaOnClose, useLobbyChat } from '../lib/chat.ts';
import { townMemory } from '../town/memory.ts';

const MINUTE = 60_000;
const VIEW = { w: 1280, h: 720 };
const WALK = 250; // px per second
const RUN = 1.3;
const PET = 78;
const HEN = 58;
/** How close (px from your pet's feet) something has to be to use it. */
const REACH = 52;
/** Meadow drawn around the fence, in cells. */
const MARGIN = 4;
const BUD: Record<string, string> = { 'food.carrot_seeds': '#FF8C42', 'food.moonberry_seeds': '#7FA7FF' };

/** "2h 15m" / "40m" / "5m". */
function duration(ms: number) {
  const m = Math.max(0, Math.ceil(ms / MINUTE));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** Where a row is right now, counting on from what the server last said. */
function rowNow(row: FarmRowDTO, field: FarmFieldDTO, now: number, fetchedAt: number) {
  const need = field.growMinutes * MINUTE;
  const wetUntil = row.wetUntil ? new Date(row.wetUntil).getTime() : 0;
  const then = new Date(field.serverNow).getTime();
  const serverNow = then + (now - fetchedAt);
  // Wet time since the server's answer: from then until now or until it dried, whichever is first.
  const extra = row.seedId ? Math.max(0, Math.min(serverNow, wetUntil) - then) : 0;
  const grown = Math.min(need, row.grownMs + extra);
  const wetLeft = Math.max(0, wetUntil - serverNow);
  return { grown, need, ready: row.ready || (!!row.seedId && grown >= need), wet: wetLeft > 0, wetLeft };
}

/** Where the Farm Fields gate is on the world map (client world/world.ts EXTRA_OBJECTS 'farm-gate'). */
const WORLD_GATE = { x: 9640, y: 1180 };

/** Back out to the world map, in front of the farm gate if we don't know where you were. */
function worldPath() {
  townMemory.world ??= { ...WORLD_GATE };
  return '/world';
}

/** A number from 0 to 1 that's always the same for the same text. */
function hash01(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** Distance from a point to a rectangle (0 inside it). */
function distTo(r: Px, x: number, y: number) {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

type Target = { id: string; rect: Px };

export function FarmFieldPage() {
  const { ownerId } = useParams();
  const me = useMe().data;
  const visiting = ownerId && ownerId !== me?.id ? ownerId : undefined;
  const field = useFarmField(visiting);
  const pets = usePets();
  const catalog = useCatalogLookup();
  if (ownerId && me && ownerId === me.id) return <Navigate to="/farm" replace />;
  if (field.error) return <ErrorBox error={field.error} />;
  if (!field.data || !pets.data || !catalog) return <Loading label="Walking out to the farm..." />;
  const pet = pets.data.find((p) => p.id === townMemory.petId) ?? pets.data[0];
  if (!pet) {
    return (
      <div className="card">
        <p>You need a pet to walk around the farm. Adopt one first!</p>
      </div>
    );
  }
  return <FarmLevel key={field.data.ownerId} field={field.data} pet={pet} meId={me?.id ?? ''} refetch={() => void field.refetch()} />;
}

function FarmLevel({ field: f, pet, meId, refetch }: { field: FarmFieldDTO; pet: PetDTO; meId: string; refetch: () => void }) {
  const catalog = useCatalogLookup()!;
  const inventory = useInventory();
  const act = useFarmAction();
  const buy = useBuy();
  const toast = useToast();
  const navigate = useNavigate();
  const area = farmArea(f.ownerId);
  const chat = useLobbyChat(f.owned);
  useLeaveAreaOnClose(area);

  const [now, setNow] = useState(Date.now());
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [near, setNear] = useState<string | null>(null);
  const [open, setOpen] = useState<null | 'shop' | { plant: number } | { hens: string }>(null);
  const [placing, setPlacing] = useState<null | { kind: string; moveId?: string }>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const [splash, setSplash] = useState<number | null>(null);

  useEffect(() => setFetchedAt(Date.now()), [f]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1_600);
    return () => clearInterval(id);
  }, []);
  // Check in with the server every minute (rows dry out, eggs get laid, the owner builds).
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  useEffect(() => {
    const id = setInterval(() => refetchRef.current(), 60_000);
    return () => clearInterval(id);
  }, []);

  const land = f.landSteps[Math.min(f.land, f.landSteps.length - 1)]!;
  const W = land.w * C;
  const H = land.h * C;
  const kinds = useMemo(() => new Map(f.buildingKinds.map((k) => [k.id, k])), [f.buildingKinds]);
  const rectOf = (b: { kind: string; x: number; y: number }) => {
    const k = kinds.get(b.kind);
    return toPx({ x: b.x, y: b.y, w: k?.w ?? 1, h: k?.h ?? 1 });
  };
  const gate = toPx(FARM_GATE);
  const owned = useMemo(() => new Map((inventory.data ?? []).map((e) => [e.itemId, e.quantity - e.inUse])), [inventory.data]);

  // ---- things you can walk up to ----
  const targets: Target[] = [{ id: 'gate', rect: { x: -C, y: gate.y, w: C * 1.2, h: gate.h } }];
  if (!f.owned) targets.push({ id: 'sale', rect: toPx({ x: 4, y: 12, w: 1, h: 1 }) });
  else {
    for (let slot = 0; slot < f.maxRows; slot++) targets.push({ id: `row:${slot}`, rect: toPx(gardenSlotRect(slot)) });
    for (const b of f.buildings) targets.push({ id: `b:${b.id}`, rect: rectOf(b) });
  }
  // Buildings are solid; so is everything outside the fence (except the way out of the gate).
  const solids = f.buildings.map(rectOf);

  // ---- the walking loop: keys, movement, camera, what's near, telling others where we are ----
  const meRef = useRef({ x: FARM_SPAWN.x * C, y: FARM_SPAWN.y * C, facing: 1 as 1 | -1, moving: false });
  const petEl = useRef<HTMLDivElement>(null);
  const worldEl = useRef<HTMLDivElement>(null);
  const stageEl = useRef<HTMLDivElement>(null);
  const wrapEl = useRef<HTMLDivElement>(null);
  const cam = useRef({ x: 0, y: 0, scale: 1 });
  const walkTo = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ targets, solids, W, H, placing, near, primary: (_id: string) => {}, chatLive: chat.status === 'live', move: chat.move });
  live.current = { ...live.current, targets, solids, W, H, placing, near, chatLive: chat.status === 'live', move: chat.move };

  useEffect(() => {
    const keys = new Set<string>();
    const sent = { x: -1, y: -1, moving: false, facing: 1, at: 0, live: false };
    let last = performance.now();
    let raf = 0;
    let left = false;

    const blocked = (x: number, y: number, fromX: number, fromY: number) => {
      const L = live.current;
      const inGate = y > gate.y + 10 && y < gate.y + gate.h - 6;
      if (x < (inGate ? -40 : 22) || x > L.W - 22 || y < 40 || y > L.H - 10) return true;
      // A building put down on top of you doesn't trap you: you can walk out of it.
      return L.solids.some((r) => {
        const hit = (px: number, py: number) => px > r.x - 18 && px < r.x + r.w + 18 && py > r.y + 6 && py < r.y + r.h + 8;
        return hit(x, y) && !hit(fromX, fromY);
      });
    };

    const step = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const L = live.current;
      const m = meRef.current;
      let vx = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      let vy = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
      if (vx || vy) walkTo.current = null;
      else if (walkTo.current) {
        const dx = walkTo.current.x - m.x;
        const dy = walkTo.current.y - m.y;
        const d = Math.hypot(dx, dy);
        if (d < 6) walkTo.current = null;
        else {
          vx = dx / d;
          vy = dy / d;
        }
      }
      const len = Math.hypot(vx, vy);
      m.moving = len > 0;
      if (len) {
        const speed = WALK * (keys.has('run') ? RUN : 1) * dt;
        const ox = m.x;
        const oy = m.y;
        const nx = m.x + (vx / len) * speed;
        const ny = m.y + (vy / len) * speed;
        if (!blocked(nx, m.y, ox, oy)) m.x = nx;
        if (!blocked(m.x, ny, ox, oy)) m.y = ny;
        if (m.x === ox && m.y === oy) walkTo.current = null;
        if (vx) m.facing = vx < 0 ? -1 : 1;
      }
      // Out through the gate: back to the world.
      if (m.x < -20 && !left) {
        left = true;
        navigate(worldPath());
        return;
      }

      // Camera: follow the pet, stay over the farm.
      const wrap = wrapEl.current;
      const scale = wrap ? Math.min(1, wrap.clientWidth / VIEW.w) : 1;
      const minX = -MARGIN * C;
      const maxX = L.W + MARGIN * C - VIEW.w;
      const minY = -MARGIN * C;
      const maxY = L.H + MARGIN * C - VIEW.h;
      const cx = maxX < minX ? (minX + maxX) / 2 : Math.min(maxX, Math.max(minX, m.x - VIEW.w / 2));
      const cy = maxY < minY ? (minY + maxY) / 2 : Math.min(maxY, Math.max(minY, m.y - VIEW.h / 2));
      cam.current = { x: cx, y: cy, scale };
      if (worldEl.current) worldEl.current.style.transform = `translate(${-cx}px, ${-cy}px)`;
      if (stageEl.current) stageEl.current.style.transform = `scale(${scale})`;
      if (wrap) wrap.style.height = `${VIEW.h * scale}px`;
      const el = petEl.current;
      if (el) {
        el.style.left = `${m.x - PET / 2}px`;
        el.style.top = `${m.y - PET + 4}px`;
        el.style.zIndex = String(Math.round(m.y));
        el.classList.toggle('is-left', m.facing < 0);
        el.classList.toggle('is-moving', m.moving);
      }

      // What's near enough to use.
      let best: string | null = null;
      let bestD = REACH;
      for (const tg of L.targets) {
        const d = distTo(tg.rect, m.x, m.y);
        if (d < bestD) {
          bestD = d;
          best = tg.id;
        }
      }
      if (best !== L.near) {
        L.near = best;
        setNear(best);
      }

      // Tell visitors where we are: often while moving, right away on a change, and every 2s.
      if (L.chatLive !== sent.live) {
        sent.live = L.chatLive;
        sent.at = 0;
      }
      const moved = Math.abs(sent.x - m.x) > 1 || Math.abs(sent.y - m.y) > 1;
      if ((moved && t - sent.at >= 100) || m.moving !== sent.moving || m.facing !== sent.facing || t - sent.at >= 2000) {
        L.move({ area, petId: pet.id, x: Math.round(m.x), y: Math.round(m.y), facing: m.facing, moving: m.moving, rideId: null, alt: 0, seat: null });
        Object.assign(sent, { x: m.x, y: m.y, moving: m.moving, facing: m.facing, at: t });
      }
      raf = requestAnimationFrame(step);
    };

    const KEY: Record<string, string> = {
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
      Shift: 'run',
    };
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [role="dialog"]') !== null;
    const onDown = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const k = KEY[e.key];
      if (k) {
        keys.add(k);
        if (k !== 'run') e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && live.current.placing) setPlacing(null);
      if ((e.key === ' ' || e.key === 'e' || e.key === 'E') && live.current.near && !live.current.placing) {
        e.preventDefault();
        live.current.primary(live.current.near);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const k = KEY[e.key];
      if (k) keys.delete(k);
    };
    const onBlur = () => keys.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    raf = requestAnimationFrame(step);
    // For browser tests in dev: move the pet and read the camera.
    if (import.meta.env.DEV) Object.assign(window, { __farm: { me: meRef.current, cam: () => cam.current } });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, pet.id]);

  // ---- doing things ----
  const run = (a: FarmAction, after?: () => void) =>
    act.mutate(a, {
      onSuccess: (res) => {
        after?.();
        if (res.produceId) toast(`You harvested ${res.quantity} ${catalog.item(res.produceId)?.name ?? 'crops'}! They're in your bag.`, 'success');
        if (res.eggId) toast(`You got a ${catalog.item(res.eggId)?.name ?? 'egg'}! It's in your bag.`, 'success');
      },
      onError: (err) => toast(err instanceof ApiError ? err.message : 'Something went wrong. Try again.', 'error'),
    });

  const rowAt = (slot: number) => f.rows.find((r) => r.slot === slot) ?? null;
  const eggReady = (a: { eggAt: string }) => Date.parse(a.eggAt) <= Date.parse(f.serverNow) + (now - fetchedAt);
  const leave = () => navigate(worldPath());

  /** What Space does next to something. */
  const primary = (id: string) => {
    if (id === 'gate') return leave();
    if (!f.mine) return;
    if (id === 'sale') return run({ kind: 'buy' });
    if (id.startsWith('row:')) {
      const slot = Number(id.slice(4));
      if (slot >= f.rowSpots) return;
      const row = rowAt(slot);
      if (!row) return run({ kind: 'till', slot });
      if (!row.seedId) return setOpen({ plant: slot });
      const st = rowNow(row, f, now, fetchedAt);
      if (st.ready) return run({ kind: 'harvest', slot });
      return run({ kind: 'water', slot }, () => {
        setSplash(slot);
        setTimeout(() => setSplash(null), 1200);
      });
    }
    if (id.startsWith('b:')) {
      const b = f.buildings.find((x) => x.id === id.slice(2));
      if (!b) return;
      const ready = b.animals.find(eggReady);
      if (ready) return run({ kind: 'egg', animalId: ready.id });
      if (kinds.get(b.kind)?.capacity) setOpen({ hens: b.id });
    }
  };
  live.current.primary = primary;

  // ---- placing something (build or move): a ghost follows the pointer ----
  const othersFor = (moveId?: string) =>
    f.buildings.filter((b) => b.id !== moveId).map((b) => ({ x: b.x, y: b.y, w: kinds.get(b.kind)?.w ?? 1, h: kinds.get(b.kind)?.h ?? 1 }));
  const placingKind = placing ? kinds.get(placing.kind) : undefined;
  const ghostProblem =
    placing && placingKind && ghost ? farmPlacementProblem(land, f.maxRows, { x: ghost.x, y: ghost.y, w: placingKind.w, h: placingKind.h }, othersFor(placing.moveId)) : null;
  const toWorld = (e: React.PointerEvent) => {
    const r = stageEl.current!.getBoundingClientRect();
    const { x, y, scale } = cam.current;
    return { x: (e.clientX - r.left) / scale + x, y: (e.clientY - r.top) / scale + y };
  };
  const cellUnder = (e: React.PointerEvent, k: { w: number; h: number }) => {
    const p = toWorld(e);
    return { x: Math.round(p.x / C - k.w / 2), y: Math.round(p.y / C - k.h / 2) };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!placing || !placingKind) return;
    const g = cellUnder(e, placingKind);
    if (!ghost || ghost.x !== g.x || ghost.y !== g.y) setGhost(g);
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, .farmlv__panel, .farmlv__banner')) return;
    if (!placing || !placingKind) {
      walkTo.current = toWorld(e);
      return;
    }
    const g = cellUnder(e, placingKind);
    setGhost(g);
    const problem = farmPlacementProblem(land, f.maxRows, { ...g, w: placingKind.w, h: placingKind.h }, othersFor(placing.moveId));
    if (problem) return toast(problem, 'error');
    const done = () => {
      setPlacing(null);
      setGhost(null);
    };
    if (placing.moveId) run({ kind: 'move', id: placing.moveId, ...g }, done);
    else
      run({ kind: 'build', building: placing.kind, ...g }, () => {
        done();
        toast(`Your ${placingKind.name} is built!`, 'success');
      });
  };

  // ---- drawing ----
  const walkers = useSyncExternalStore(chat.walkers.subscribe, chat.walkers.get);
  const others = [...walkers.values()].filter((w) => w.area === area && w.userId !== meId);

  const layers: Layer[] = [];
  // The fence all the way round, with the gate gap on the left.
  const gateGap: [number, number] = [gate.y, gate.y + gate.h];
  layers.push(
    svgLayer(
      'fence-back',
      { x: 0, y: 0, w: W, h: H },
      0,
      <>
        {hFence(0, W, 0, 'ft')}
        {vFence(0, 0, H, 'fl', [gateGap])}
        {vFence(W, 0, H, 'fr')}
      </>,
    ),
  );
  layers.push(svgLayer('fence-front', { x: 0, y: H - 2, w: W, h: 2 }, H, <>{hFence(0, W, H, 'fb')}</>));
  layers.push(...meadowLayers(land, gate.y + gate.h / 2));
  if (!f.owned) layers.push(sprite('sale', '/assets/world/sprites/plot-sign.webp', { w: 148, h: 126, ax: 74, ay: 98 }, 4.5 * C, 12.9 * C, 1.1, 12.9 * C));
  for (const b of f.buildings) {
    if (placing?.moveId === b.id) continue;
    layers.push(...buildingLayers(b.id, b.kind, rectOf(b)));
  }
  if (placing && placingKind && ghost) {
    const r = toPx({ x: ghost.x, y: ghost.y, w: placingKind.w, h: placingKind.h });
    layers.push(...buildingLayers('ghost', placing.kind, r, { ghost: true }));
    layers.push({
      key: 'ghost-pad',
      z: 1,
      node: <div key="ghost-pad" className={`farmlv__pad ${ghostProblem ? 'is-bad' : 'is-ok'}`} style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: 1 }} />,
    });
  }

  // Puffhens wander their yards: a new spot every few seconds, the same for everyone watching.
  const tick = Math.floor(now / 1_600);
  const hens: { key: string; x: number; y: number; left: boolean; animal: FarmBuildingDTO['animals'][number] }[] = [];
  for (const b of f.buildings) {
    if (placing?.moveId === b.id) continue;
    const yard = yardOf(b.kind, rectOf(b));
    b.animals.forEach((a, i) => {
      const at = (s: number) => {
        const n = Math.floor((s + i) / 2);
        return { x: yard.x + hash01(`${a.id}:x:${n}`) * yard.w, y: yard.y + HEN * 0.6 + hash01(`${a.id}:y:${n}`) * Math.max(1, yard.h - HEN * 0.6) };
      };
      const p = at(tick);
      const prev = at(tick - 2);
      hens.push({ key: a.id, x: p.x, y: p.y, left: p.x < prev.x, animal: a });
    });
  }

  const nearTarget = near ? targets.find((t) => t.id === near) : undefined;

  return (
    <div className="farmlv">
      <div className="farmlv__head">
        <Link to="/world" onClick={() => worldPath()} className="back-link">
          <BackIcon size={18} /> Back outside
        </Link>
        <h1>{f.mine ? 'Your Farm' : `${f.ownerName}'s Farm`}</h1>
        {f.mine && f.owned && (
          <button type="button" className="btn btn--sun" onClick={() => setOpen('shop')}>
            Farm shop
          </button>
        )}
      </div>
      <div ref={wrapEl} className="farmlv__wrap">
        <div ref={stageEl} className="farmlv__stage" style={{ width: VIEW.w, height: VIEW.h }} onPointerMove={onPointerMove} onPointerDown={onPointerDown}>
          <div ref={worldEl} className="farmlv__world">
            <div className="farmlv__meadow" style={{ left: -MARGIN * C, top: -MARGIN * C, width: W + MARGIN * C * 2, height: H + MARGIN * C * 2 }} />
            <div className="farmlv__land" style={{ left: 0, top: 0, width: W, height: H }} />
            <div className="farmlv__path" style={{ left: -MARGIN * C, top: gate.y + 14, width: MARGIN * C + C * 2.2, height: gate.h - 28 }} />
            {f.owned && <Garden f={f} now={now} fetchedAt={fetchedAt} splash={splash} near={near} />}
            {layers.map((l) => l.node)}
            {hens.map((h) => {
              const item = catalog.item(h.animal.itemId);
              const info = item?.category === 'furniture' ? item.farmAnimal : undefined;
              return (
                <div key={h.key} className={`farmlv__hen ${h.left ? 'is-left' : ''}`} style={{ left: h.x - HEN / 2, top: h.y - HEN, zIndex: Math.round(h.y) }}>
                  <PetAvatar speciesId={info?.speciesId ?? 'puffhen'} colorId={info?.colorId ?? 'cream'} pose="walk" size={HEN} />
                  {eggReady(h.animal) && info && (
                    <button type="button" className="farmlv__egg" aria-label="Collect the egg" disabled={!f.mine || act.isPending} onClick={() => run({ kind: 'egg', animalId: h.animal.id })}>
                      <ItemIcon itemId={info.eggId} size={26} />
                    </button>
                  )}
                </div>
              );
            })}
            {others.map((w) => (
              <div key={w.userId} className={`farmlv__walker ${w.facing < 0 ? 'is-left' : ''}`} style={{ left: w.x - PET / 2, top: w.y - PET + 4, zIndex: Math.round(w.y) }}>
                <PetAvatar speciesId={w.pet.speciesId} colorId={w.pet.colorId} outfit={w.pet.outfit} pose={w.moving ? 'walk' : 'idle'} size={PET} />
                <span className="farmlv__name">{w.displayName}</span>
              </div>
            ))}
            <div ref={petEl} className="farmlv__me" style={{ left: meRef.current.x - PET / 2, top: meRef.current.y - PET + 4 }}>
              <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose="walk" size={PET} />
            </div>
            {nearTarget && !placing && (
              <div className="farmlv__ring" style={{ left: nearTarget.rect.x - 6, top: nearTarget.rect.y - 6, width: nearTarget.rect.w + 12, height: nearTarget.rect.h + 12 }} />
            )}
          </div>
          {placing && placingKind && (
            <div className="farmlv__banner">
              <span>
                {placing.moveId ? 'Moving' : 'Building'} your {placingKind.name}: click a spot on your land.
                {ghostProblem && <b> {ghostProblem}</b>}
              </span>
              <button type="button" className="btn btn--plain" onClick={() => setPlacing(null)}>
                Cancel
              </button>
            </div>
          )}
          {!placing && (
            <NearPanel
              id={near}
              f={f}
              now={now}
              fetchedAt={fetchedAt}
              busy={act.isPending}
              run={run}
              primary={primary}
              eggReady={eggReady}
              openHens={(id) => setOpen({ hens: id })}
              move={(b) => {
                setPlacing({ kind: b.kind, moveId: b.id });
                setGhost({ x: b.x, y: b.y });
              }}
            />
          )}
          <div className="farmlv__hint">Arrow keys or WASD to walk (Shift to run), or click where to go. Space uses what's next to you.</div>
        </div>
      </div>

      {open === 'shop' && (
        <FarmShop
          f={f}
          busy={act.isPending}
          onClose={() => setOpen(null)}
          run={run}
          build={(kind) => {
            setOpen(null);
            setGhost(null);
            setPlacing({ kind });
          }}
        />
      )}
      {open && typeof open === 'object' && 'plant' in open && (
        <PlantModal
          f={f}
          owned={owned}
          busy={act.isPending || buy.isPending}
          onClose={() => setOpen(null)}
          plant={(seedId) => {
            const slot = open.plant;
            setOpen(null);
            run({ kind: 'plant', slot, seedId });
          }}
          buySeeds={(itemId, quantity) => buy.mutate({ itemId, quantity }, { onError: (err) => toast(err instanceof ApiError ? err.message : 'Could not buy seeds.', 'error') })}
        />
      )}
      {open && typeof open === 'object' && 'hens' in open && <HensModal f={f} buildingId={open.hens} busy={act.isPending} onClose={() => setOpen(null)} run={run} eggReady={eggReady} />}
    </div>
  );
}

/** The garden area: a slot for each row, drawn as grass, tilled dirt, growing plants or crops. */
function Garden({ f, now, fetchedAt, splash, near }: { f: FarmFieldDTO; now: number; fetchedAt: number; splash: number | null; near: string | null }) {
  const catalog = useCatalogLookup()!;
  const g = toPx(gardenRect(f.maxRows));
  return (
    <>
      <div className="farmlv__garden" style={{ left: g.x - C * 0.5, top: g.y - C * 0.6, width: g.w + C, height: g.h + C * 1.1 }} />
      {Array.from({ length: f.maxRows }, (_, slot) => {
        const r = toPx(gardenSlotRect(slot));
        const style = { left: r.x, top: r.y, width: r.w, height: r.h };
        const row = f.rows.find((x) => x.slot === slot);
        const isNear = near === `row:${slot}`;
        if (slot >= f.rowSpots) {
          return (
            <div key={slot} className="farmlv__slot is-locked" style={style}>
              <span>Row spot for sale</span>
            </div>
          );
        }
        if (!row) {
          return (
            <div key={slot} className={`farmlv__slot is-empty ${isNear ? 'is-near' : ''}`} style={style}>
              <span>Make a row here</span>
            </div>
          );
        }
        if (!row.seedId) return <div key={slot} className="farmlv__slot is-dirt" style={style} />;
        const st = rowNow(row, f, now, fetchedAt);
        const seed = catalog.item(row.seedId);
        const produceId = seed?.category === 'food' ? seed.produceId : undefined;
        const progress = st.grown / st.need;
        return (
          <div key={slot} className={`farmlv__slot is-dirt ${st.wet ? 'is-wet' : 'is-dry'} ${st.ready ? 'is-ready' : ''}`} style={style}>
            <div className="farmlv__plants">
              {Array.from({ length: 7 }, (_, i) =>
                st.ready && produceId ? <ItemIcon key={i} itemId={produceId} size={42} /> : <Plant key={i} stage={progress} color={BUD[row.seedId!] ?? '#E5484D'} />,
              )}
            </div>
            {!st.ready && (
              <span className="farmlv__meter" aria-hidden="true">
                <span style={{ width: `${progress * 100}%` }} />
              </span>
            )}
            {!st.ready && !st.wet && <span className="farmlv__thirsty" aria-label="Thirsty" />}
            {splash === slot && <span className="farm-row__splash" aria-hidden="true" />}
          </div>
        );
      })}
    </>
  );
}

/** The panel for what your pet is standing next to. */
function NearPanel(props: {
  id: string | null;
  f: FarmFieldDTO;
  now: number;
  fetchedAt: number;
  busy: boolean;
  run: (a: FarmAction) => void;
  primary: (id: string) => void;
  eggReady: (a: { eggAt: string }) => boolean;
  openHens: (buildingId: string) => void;
  move: (b: FarmBuildingDTO) => void;
}) {
  const { id, f, now, fetchedAt, busy, run, primary, eggReady } = props;
  const catalog = useCatalogLookup()!;
  if (!id) return null;
  const btn = (label: React.ReactNode, onClick: () => void, cls = 'btn--sun') => (
    <button type="button" className={`btn ${cls}`} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
  let title: React.ReactNode = null;
  let text: React.ReactNode = null;
  let buttons: React.ReactNode = null;

  if (id === 'gate') {
    title = 'The gate';
    buttons = btn('Back to the world', () => primary('gate'), 'btn--plain');
  } else if (id === 'sale') {
    title = 'This land is for sale!';
    text = `A garden for up to ${f.maxRows} rows (${f.startRows} to start), plus land for pens, barns and more.`;
    if (f.mine)
      buttons = btn(
        <>
          Buy it for <Coins amount={f.plotPrice} size={18} />
        </>,
        () => primary('sale'),
      );
  } else if (id.startsWith('row:')) {
    const slot = Number(id.slice(4));
    const row = f.rows.find((r) => r.slot === slot);
    if (slot >= f.rowSpots) {
      title = 'A row spot for sale';
      text = `You have ${f.rowSpots} of ${f.maxRows} row spots.`;
      if (f.mine)
        buttons = btn(
          <>
            Buy a row spot for <Coins amount={f.rowPrice} size={18} />
          </>,
          () => run({ kind: 'buyRow' }),
          'btn--mint',
        );
    } else if (!row) {
      title = 'An empty spot';
      text = 'Dig a row here, then plant it.';
      if (f.mine) buttons = btn('Make a row', () => primary(id), 'btn--mint');
    } else if (!row.seedId) {
      title = 'A row, ready for seeds';
      text = `Takes ${f.seedsPerRow} seeds, gives ${f.harvestPerRow} crops.`;
      if (f.mine) buttons = btn('Plant seeds', () => primary(id));
    } else {
      const st = rowNow(row, f, now, fetchedAt);
      title = catalog.item(row.seedId)?.name.replace(/ Seeds$/, '') ?? 'Crops';
      text = st.ready
        ? 'Ready to pick!'
        : st.wet
          ? `Growing! Wet for ${duration(st.wetLeft)} more. ${duration(st.need - st.grown)} to go.`
          : `Thirsty! Growing is paused. ${duration(st.need - st.grown)} to go.`;
      if (f.mine) buttons = st.ready ? btn('Harvest!', () => primary(id)) : btn('Water', () => primary(id), st.wet ? 'btn--plain' : 'btn--sky farm-row__thirsty');
    }
  } else if (id.startsWith('b:')) {
    const b = f.buildings.find((x) => x.id === id.slice(2));
    const kind = b && f.buildingKinds.find((k) => k.id === b.kind);
    if (!b || !kind) return null;
    title = kind.name;
    if (kind.capacity) {
      const ready = b.animals.filter(eggReady).length;
      text = `${b.animals.length} of ${kind.capacity} Puffhens live here.${ready ? ` ${ready} egg${ready === 1 ? '' : 's'} ready!` : ''}`;
    } else text = kind.description;
    if (f.mine) {
      buttons = (
        <>
          {kind.capacity > 0 && b.animals.some(eggReady) && btn('Collect an egg', () => primary(id))}
          {kind.capacity > 0 && btn('Puffhens', () => props.openHens(b.id), 'btn--mint')}
          {btn('Move', () => props.move(b), 'btn--plain')}
        </>
      );
    }
  }
  return (
    <div className="farmlv__panel">
      <div className="farmlv__panel-text">
        <b>{title}</b>
        {text && <span>{text}</span>}
      </div>
      <div className="farmlv__panel-btns">{buttons}</div>
    </div>
  );
}

function FarmShop({ f, busy, onClose, run, build }: { f: FarmFieldDTO; busy: boolean; onClose: () => void; run: (a: FarmAction) => void; build: (kind: string) => void }) {
  const next = f.landSteps[f.land + 1];
  const size = f.landSteps[Math.min(f.land, f.landSteps.length - 1)]!;
  return (
    <Modal
      wide
      title="Farm shop"
      onClose={onClose}
      footer={
        <span className="muted">
          You have <Coins amount={f.coins} size={18} />
        </span>
      }
    >
      <h3>Build</h3>
      <div className="farmlv__shop">
        {f.buildingKinds.map((k) => {
          const have = f.buildings.filter((b) => b.kind === k.id).length;
          const art = BUILD_ART[k.id];
          return (
            <div key={k.id} className="farmlv__card">
              {art && <img src={art.src} alt="" />}
              <b>{k.name}</b>
              <small>{k.description}</small>
              <small className="muted">
                Size {k.w} x {k.h}. You have {have} of {k.max}.
              </small>
              <button type="button" className="btn btn--sun" disabled={busy || have >= k.max || f.coins < k.price} onClick={() => build(k.id)}>
                Build for <Coins amount={k.price} size={18} />
              </button>
            </div>
          );
        })}
      </div>
      <h3>Land</h3>
      <div className="farmlv__land-row">
        <span>
          Your land is {size.w} x {size.h} spaces.{' '}
          {next ? `More land makes it ${next.w} x ${next.h}: the fence moves out to the right and down.` : 'It is as big as a farm gets!'}
        </span>
        {next && (
          <button type="button" className="btn btn--mint" disabled={busy || f.coins < next.price} onClick={() => run({ kind: 'buyLand' })}>
            Buy more land for <Coins amount={next.price} size={18} />
          </button>
        )}
      </div>
      <div className="farmlv__land-row">
        <span>
          Row spots in your garden: {f.rowSpots} of {f.maxRows}.
        </span>
        {f.rowSpots < f.maxRows && (
          <button type="button" className="btn btn--mint" disabled={busy || f.coins < f.rowPrice} onClick={() => run({ kind: 'buyRow' })}>
            Buy a row spot for <Coins amount={f.rowPrice} size={18} />
          </button>
        )}
      </div>
    </Modal>
  );
}

function HensModal({
  f,
  buildingId,
  busy,
  onClose,
  run,
  eggReady,
}: {
  f: FarmFieldDTO;
  buildingId: string;
  busy: boolean;
  onClose: () => void;
  run: (a: FarmAction) => void;
  eggReady: (a: { eggAt: string }) => boolean;
}) {
  const catalog = useCatalogLookup()!;
  const b = f.buildings.find((x) => x.id === buildingId);
  const kind = b && f.buildingKinds.find((k) => k.id === b.kind);
  if (!b || !kind) return null;
  const full = b.animals.length >= kind.capacity;
  return (
    <Modal title={`${kind.name}: ${b.animals.length} of ${kind.capacity} Puffhens`} onClose={onClose}>
      {b.animals.length > 0 && (
        <div className="farmlv__hens">
          {b.animals.map((a) => {
            const item = catalog.item(a.itemId);
            const info = item?.category === 'furniture' ? item.farmAnimal : undefined;
            return (
              <div key={a.id} className="farmlv__hen-card">
                <PetAvatar speciesId={info?.speciesId ?? 'puffhen'} colorId={info?.colorId ?? 'cream'} pose="idle" size={64} />
                <b>{item?.name}</b>
                {eggReady(a) ? (
                  <button type="button" className="btn btn--sun" disabled={busy} onClick={() => run({ kind: 'egg', animalId: a.id })}>
                    Collect egg
                  </button>
                ) : (
                  <small className="muted">Egg in {duration(Date.parse(a.eggAt) - Date.parse(f.serverNow))}</small>
                )}
              </div>
            );
          })}
        </div>
      )}
      <h3>{full ? 'This home is full!' : 'Add a Puffhen'}</h3>
      {!full && (
        <div className="farmlv__hens">
          {f.animalIds.map((id) => {
            const item = catalog.item(id);
            const info = item?.category === 'furniture' ? item.farmAnimal : undefined;
            if (!item || !info) return null;
            return (
              <div key={id} className="farmlv__hen-card">
                <PetAvatar speciesId={info.speciesId} colorId={info.colorId} pose="idle" size={64} />
                <b>{item.name}</b>
                <small className="muted">An egg every {info.layMinutes} minutes</small>
                <button type="button" className="btn btn--mint" disabled={busy || f.coins < item.price} onClick={() => run({ kind: 'animal', buildingId: b.id, itemId: id })}>
                  Buy for <Coins amount={item.price} size={18} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function PlantModal({
  f,
  owned,
  busy,
  onClose,
  plant,
  buySeeds,
}: {
  f: FarmFieldDTO;
  owned: Map<string, number>;
  busy: boolean;
  onClose: () => void;
  plant: (seedId: string) => void;
  buySeeds: (itemId: string, quantity: number) => void;
}) {
  const catalog = useCatalogLookup()!;
  const seeds = f.seedIds.map((id) => ({ id, item: catalog.item(id), have: owned.get(id) ?? 0 }));
  return (
    <Modal title="Plant this row" onClose={onClose}>
      <p>A row takes {f.seedsPerRow} seeds of one kind and gives {f.harvestPerRow} crops.</p>
      <div className="farm__seed-pick">
        {seeds.map((s) => {
          const short = f.seedsPerRow - s.have;
          return (
            <div key={s.id} className="farm__seed-card">
              <ItemIcon itemId={s.id} size={56} />
              <b>{s.item?.name}</b>
              <small>You have {s.have}</small>
              {short <= 0 ? (
                <button className="btn btn--sun" disabled={busy} onClick={() => plant(s.id)}>
                  Plant {f.seedsPerRow}
                </button>
              ) : (
                <button className="btn btn--mint" disabled={busy || !s.item} onClick={() => buySeeds(s.id, short)}>
                  Buy {short} for <Coins amount={(s.item?.price ?? 0) * short} size={18} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
