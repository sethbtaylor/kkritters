// The new big world map (a test page at /world for now; friends still use the grid town at
// /town). Your pet walks around a huge drawn map: arrow keys or WASD (Shift to run), or tap
// where to go. Walk up to a door to go in. Only what's near the camera is drawn.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { PetDTO } from '@kk/shared';
import { useCatalogLookup, useChallenges, usePets, type CatalogLookup } from '../api/hooks.ts';
import { useManifest, type SpriteManifest } from '../art/manifest.ts';
import { loadPetImage } from '../art/petImage.ts';
import { BagContents } from '../components/BagContents.tsx';
import { ChallengesContents } from '../components/ChallengesContents.tsx';
import { FriendsPanel } from '../components/Friends.tsx';
import { BagIcon, HomeIcon, TownIcon, TrophyIcon } from '../components/Icons.tsx';
import { Modal } from '../components/Modal.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { leftPlaces, townMemory } from '../town/memory.ts';
import { NPCS } from '../town/npcs.ts';
import { placeById } from '../town/places.ts';
import { actionOf, prepareWorld, useWorldData, WORLD_BASE, type PreparedWorld, type WorldAction, type WorldObject } from '../world/world.ts';

const WALK_SPEED = 300; // world px per second
const RUN_FACTOR = 1.7;
const PET_SIZE = 78;
const NPC_SIZE = 72;
/** The view is at most this much of the world (the map's own rule is 1920 x 1080). */
const VIEW_W = 1600;
const VIEW_H = 900;
const TOWN_SQUARE = { x: 6144, y: 3950 };
const TALK_SECONDS = 4.5;

export function WorldPage() {
  const world = useWorldData();
  const pets = usePets();
  const catalog = useCatalogLookup();
  const { data: manifest } = useManifest();
  const prepared = useMemo(() => (world.data ? prepareWorld(world.data) : null), [world.data]);

  if (world.error) return <ErrorBox error={world.error} />;
  if (!prepared || !pets.data || !catalog || !manifest) return <Loading label="Unrolling the map..." />;
  const pet = pets.data.find((p) => p.id === townMemory.petId) ?? pets.data[0];
  if (!pet) {
    return (
      <div className="card empty empty--big">
        <h2>Adopt a pet to explore the world!</h2>
        <Link to="/adopt" className="btn btn--sun">
          Adopt a pet
        </Link>
      </div>
    );
  }
  return <WorldScene world={prepared} pet={pet} catalog={catalog} manifest={manifest} />;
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

function WorldScene({ world, pet, catalog, manifest }: { world: PreparedWorld; pet: PetDTO; catalog: CatalogLookup; manifest: SpriteManifest }) {
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const viewRef = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState<Near | null>(null);
  const [zone, setZone] = useState<{ name: string; at: number } | null>(null);
  const [open, setOpen] = useState<'bag' | 'challenges' | 'friends' | null>(null);
  const challengesLeft = useChallenges().data?.challenges.filter((c) => !c.done).length ?? 0;
  const teleportRef = useRef<(x: number, y: number) => void>(() => {});
  const modalOpen = useRef(false);
  modalOpen.current = open !== null;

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

  useEffect(() => {
    leftPlaces();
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
    const pets = new Map<string, HTMLImageElement | null>();
    const petImg = (speciesId: string, colorId?: string) => {
      const key = `${speciesId}:${colorId ?? ''}`;
      if (!pets.has(key)) {
        pets.set(key, null);
        const color = (colorId && catalog.color(colorId)) || catalog.color(catalog.speciesById(speciesId)?.colorIds?.[0] ?? '') || catalog.colors[0]!;
        void loadPetImage(manifest, speciesId, color).then((im) => pets.set(key, im));
      }
      return pets.get(key) ?? null;
    };

    // ---- where you are ----
    const startAt = () => {
      const s = townMemory.world;
      if (s && world.walkable(s.x, s.y)) return s;
      return findWalkable(world, TOWN_SQUARE.x, TOWN_SQUARE.y);
    };
    const me = { ...startAt(), facing: 1 as 1 | -1, moving: false, t: 0 };
    let target: { x: number; y: number; then?: () => void } | null = null;
    const keys = { up: false, down: false, left: false, right: false, run: false };
    const talk = new Map<string, { line: string; until: number }>();
    let nearKey = '';
    let zoneName = '';
    let cssW = 800;
    let cssH = 500;
    let zoom = 1;
    let camX = 0;
    let camY = 0;
    let clock = 0;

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

    const remember = () => (townMemory.world = { x: me.x, y: me.y });

    // ---- what's near, and what using it does ----
    const doAction = (o: WorldObject, a: WorldAction) => {
      remember();
      if (a.kind === 'place') navigate(`/town/${a.placeId}`);
      else if (a.kind === 'link') navigate(a.to);
      else if (a.kind === 'friends') setOpen('friends');
    };
    const actionLabel = (o: WorldObject, a: WorldAction) => {
      if (a.kind === 'place') return `Go inside ${placeById(a.placeId, 0)?.name ?? 'the building'}`;
      if (a.kind === 'link') return a.label;
      if (a.kind === 'friends') return 'Look at the friend board';
      return a.text;
    };
    const interactive = data.objects
      .map((o) => ({ o, a: actionOf(o), s: data.sprites[o.id] }))
      .filter((e): e is { o: WorldObject; a: WorldAction; s: NonNullable<typeof e.s> } => !!e.a && !!e.s);
    const isNear = (o: WorldObject, w: number, x = me.x, y = me.y) => Math.abs(x - o.x) < Math.max(70, w * 0.4) && y - o.y > -12 && y - o.y < 110;
    const npcNear = (n: NpcSpot, x = me.x, y = me.y) => (n.x - x) ** 2 + (n.y - y) ** 2 < 95 * 95;

    const sayHi = (n: NpcSpot) => {
      talk.set(n.id, { line: n.lines[Math.floor(Math.random() * n.lines.length)]!, until: clock + TALK_SECONDS });
    };

    const findNear = (): Near | null => {
      for (const n of npcs) if (npcNear(n)) return { key: `npc:${n.id}`, label: `Talk to ${n.name}`, act: () => sayHi(n) };
      for (const { o, a, s } of interactive) {
        if (!isNear(o, s.w - 24)) continue;
        const key = `${o.id}@${o.x},${o.y}`;
        return a.kind === 'soon' ? { key, label: a.text } : { key, label: actionLabel(o, a), act: () => doAction(o, a) };
      }
      return null;
    };
    let nearNow: Near | null = null;
    const useNear = () => nearNow?.act?.();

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
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = keyMap[e.code];
      if (k) keys[k] = false;
    };
    const release = () => Object.assign(keys, { up: false, down: false, left: false, right: false, run: false });

    const onPointerDown = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const wx = camX + (e.clientX - r.left) / zoom;
      const wy = camY + (e.clientY - r.top) / zoom;
      // Tapped a character?
      for (const n of npcs) {
        if (Math.abs(wx - n.x) < NPC_SIZE / 2 && wy < n.y + 6 && wy > n.y - NPC_SIZE) {
          target = { x: n.x, y: n.y + 40, then: () => sayHi(n) };
          return;
        }
      }
      // Tapped a building or sign? Walk to its door, then use it. Front-most first.
      const hits = interactive
        .filter(({ o, s }) => wx > o.x - s.ax && wx < o.x - s.ax + s.w && wy > o.y - s.ay && wy < o.y + 8)
        .sort((p, q) => q.o.y - p.o.y);
      const hit = hits[0];
      if (hit) {
        const door = findWalkable(world, hit.o.x, hit.o.y + 40);
        target = { ...door, then: hit.a.kind === 'soon' ? undefined : () => doAction(hit.o, hit.a) };
        return;
      }
      target = { x: wx, y: wy };
    };

    teleportRef.current = (x, y) => {
      const spot = findWalkable(world, x, y);
      me.x = spot.x;
      me.y = spot.y;
      target = null;
    };

    // ---- the loop ----
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;

      let dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      let dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (!dx && !dy && target) {
        const tx = target.x - me.x;
        const ty = target.y - me.y;
        const dist = Math.hypot(tx, ty);
        if (dist < 8) {
          const then = target.then;
          target = null;
          then?.();
        } else {
          dx = tx / dist;
          dy = ty / dist;
        }
      }
      const len = Math.hypot(dx, dy);
      me.moving = len > 0;
      if (len > 0) {
        const sp = WALK_SPEED * (keys.run ? RUN_FACTOR : 1) * dt;
        const mx = (dx / len) * sp;
        const my = (dy / len) * sp;
        if (Math.abs(mx) > 0.01) me.facing = mx > 0 ? 1 : -1;
        const bx = me.x;
        const by = me.y;
        if (world.walkable(me.x + mx, me.y + my)) {
          me.x += mx;
          me.y += my;
        } else if (world.walkable(me.x + mx, me.y)) me.x += mx;
        else if (world.walkable(me.x, me.y + my)) me.y += my;
        if (target && me.x === bx && me.y === by) target = null; // stuck: give up
        me.t += dt;
      }

      // Near something? Which zone? (React only hears about changes.)
      nearNow = findNear();
      if ((nearNow?.key ?? '') !== nearKey) {
        nearKey = nearNow?.key ?? '';
        setNear(nearNow);
      }
      const z = world.zoneAt(me.x, me.y);
      if (z !== zoneName) {
        zoneName = z;
        setZone({ name: z, at: Date.now() });
      }

      draw();
      raf = requestAnimationFrame(step);
    };

    const draw = () => {
      const viewW = cssW / zoom;
      const viewH = cssH / zoom;
      camX = Math.max(0, Math.min(world.width - viewW, me.x - viewW / 2));
      camY = Math.max(0, Math.min(world.height - viewH, me.y - 40 - viewH / 2));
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

      // Sprites, characters and you, back to front.
      type Item = { y: number; draw: () => void };
      const items: Item[] = [];
      for (const d of world.visible(camX, camY, camX + viewW, camY + viewH)) {
        const s = data.sprites[d.sprite]!;
        const w = s.w * d.scale;
        const h = s.h * d.scale;
        const left = d.x - s.ax * d.scale;
        const top = d.y - s.ay * d.scale;
        if (left > camX + viewW || left + w < camX || top > camY + viewH || top + h < camY) continue;
        items.push({
          y: d.y,
          draw: () => {
            const im = img(`${WORLD_BASE}/sprites/${d.sprite}.webp`);
            if (im) ctx.drawImage(im, left, top, w, h);
          },
        });
      }
      for (const n of npcs) {
        if (n.x < camX - 100 || n.x > camX + viewW + 100 || n.y < camY - 100 || n.y > camY + viewH + 150) continue;
        const sway = Math.sin(clock * 0.6 + n.x) * 18;
        items.push({
          y: n.y,
          draw: () => {
            drawShadow(ctx, n.x + sway, n.y, NPC_SIZE);
            const im = petImg(n.speciesId);
            if (im) drawFlipped(ctx, im, n.x + sway, n.y - NPC_SIZE * 0.95, NPC_SIZE, Math.cos(clock * 0.6 + n.x) > 0 ? 1 : -1);
            nameTag(ctx, n.name, n.x + sway, n.y - NPC_SIZE - 6);
            const said = talk.get(n.id);
            if (said && said.until > clock) bubble(ctx, said.line, n.x + sway, n.y - NPC_SIZE - 34);
          },
        });
      }
      items.push({
        y: me.y,
        draw: () => {
          drawShadow(ctx, me.x, me.y, PET_SIZE);
          const bob = me.moving ? -Math.abs(Math.sin(me.t * 12)) * 6 : 0;
          const im = petImg(pet.speciesId, pet.colorId);
          if (im) drawFlipped(ctx, im, me.x, me.y - PET_SIZE * 0.95 + bob, PET_SIZE, me.facing);
        },
      });
      items.sort((a, b) => a.y - b.y);
      for (const it of items) it.draw();
      ctx.restore();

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
    if (import.meta.env.DEV) (window as unknown as { __world: unknown }).__world = { me, near: () => nearNow?.label ?? null };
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
  }, [world, pet, catalog, manifest, npcs, navigate]);

  const zoneShown = zone && Date.now() - zone.at < 3000 ? zone.name : null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!zone) return;
    const id = setTimeout(() => tick((n) => n + 1), 3100);
    return () => clearTimeout(id);
  }, [zone]);

  const onMinimap = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    teleportRef.current(((e.clientX - r.left) / r.width) * world.width, ((e.clientY - r.top) / r.height) * world.height);
  };

  return (
    <div className="world-page">
      <section className="page-head">
        <h1>The World (test)</h1>
        <p>A first look at the new map. Your friends still see the old town until it's switched over.</p>
      </section>
      <div className="world" ref={wrapRef}>
        <canvas ref={canvasRef} className="world__canvas" />
        <div className="tmap__quicklinks">
          <button type="button" className="tmap__quicklink" aria-label="Teleport to Town Square" data-tip="Teleport to Town Square" data-tip-pos="bottom" onClick={() => teleportRef.current(TOWN_SQUARE.x, TOWN_SQUARE.y)}>
            <span className="nav-pill__icon">
              <TownIcon size={22} />
            </span>
          </button>
          <button type="button" className="tmap__quicklink" aria-label="Go home" data-tip="Go home" data-tip-pos="bottom" onClick={() => navigate('/house')}>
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
        <div className="world__minimap" onClick={onMinimap} data-tip="Tap to teleport" data-tip-pos="bottom" role="button" aria-label="Map: tap to teleport">
          <img src={`${WORLD_BASE}/minimap.webp`} alt="" draggable={false} />
          <span className="world__minimap-view" ref={viewRef} />
          <span className="world__minimap-dot" ref={dotRef} />
        </div>
        {zoneShown && (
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
        ) : (
          <span className="town__hint">Walk up to a door to go in, or tap the map in the corner to jump somewhere.</span>
        )}
      </div>
      <p className="muted town__keys">Arrow keys or WASD to walk (hold Shift to run), or tap where to go. Space to use what you're next to.</p>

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

function drawShadow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = 'rgba(42,35,80,0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y - 2, size * 0.32, size * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawFlipped(ctx: CanvasRenderingContext2D, im: HTMLImageElement, cx: number, top: number, size: number, facing: 1 | -1) {
  ctx.save();
  ctx.translate(cx, top);
  if (facing < 0) ctx.scale(-1, 1);
  ctx.drawImage(im, -size / 2, 0, size, size);
  ctx.restore();
}

function nameTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.font = '700 15px Fredoka, sans-serif';
  const w = ctx.measureText(text).width + 14;
  ctx.fillStyle = 'rgba(255,248,236,0.92)';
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
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > 230 && line) {
      lines.push(line);
      line = w;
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
