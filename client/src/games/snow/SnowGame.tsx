// Snowy Slopes: your pet heads down a snowy hill on skis or a snowboard. Steer with Left/Right
// (or hold the screen where you want to go). Pass between the flags for a bonus, grab coins,
// and hit the jumps: press Space (or tap) in the air to do tricks, but finish the trick before
// you land or you'll tumble. Trees, rocks and snowmen cost a heart. Three hearts per round.
//
// Skis turn faster; a snowboard turns a bit slower but scores more for tricks.
// Score = distance / 40 + 10 per coin + 15 per gate + trick points.
import { useEffect, useRef, useState } from 'react';
import type { PetDTO } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { useManifest } from '../../art/manifest.ts';
import { HeartIcon } from '../../components/Icons.tsx';
import { bigText, drawCoin, INK, loadGameArt, makeEffects, setupCanvas } from '../kit.ts';

const W = 800;
const H = 440;
const PET_Y = 150;
const PET_SIZE = 60;
const EDGE = 46;
const START_SPEED = 260;
const MAX_SPEED = 620;
const ACCEL = 7;
const MAX_SIDE_SPEED = 430;
const AIR_SECONDS = 1.0;
const TRICK_SECONDS = 0.34;
const GATE_HALF = 72;
const HEARTS = 3;
const HURT_SECONDS = 1.3;

export type Gear = 'skis' | 'board';
const GEAR: Record<Gear, { steer: number; trickScale: number; label: string }> = {
  skis: { steer: 2400, trickScale: 1, label: 'Skis' },
  board: { steer: 1800, trickScale: 1.5, label: 'Snowboard' },
};
const GEAR_KEY = 'kk:snow:gear';
const TRICKS = [
  { name: 'Spin', points: 30 },
  { name: 'Grab', points: 25 },
  { name: 'Flip', points: 40 },
];

type ThingKind = 'tree' | 'rock' | 'snowman' | 'gate' | 'ramp' | 'coin';
interface Thing {
  kind: ThingKind;
  x: number;
  y: number;
  r: number;
  done: boolean;
}

interface Props {
  pet: PetDTO | undefined;
  onEnd: (score: number) => void;
}

function savedGear(): Gear {
  try {
    return localStorage.getItem(GEAR_KEY) === 'board' ? 'board' : 'skis';
  } catch {
    return 'skis';
  }
}

export function SnowGame({ pet, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const [hud, setHud] = useState({ score: 0, hearts: HEARTS, started: false });
  const [gear, setGear] = useState<Gear>(savedGear);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const startRef = useRef<(g: Gear) => void>(() => {});

  const pick = (g: Gear) => {
    setGear(g);
    try {
      localStorage.setItem(GEAR_KEY, g);
    } catch {
      // private mode: just don't remember it
    }
    startRef.current(g);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !manifest || !catalog) return;
    const ctx = setupCanvas(canvas, W, H);
    const art = loadGameArt(manifest, catalog, pet);
    const fx = makeEffects();

    const input = { left: false, right: false, pointerX: null as number | null };
    let gearNow: Gear = savedGear();
    let started = false;
    let over = false;
    let x = W / 2;
    let vx = 0;
    let air = 0; // seconds of air left
    let trick = 0; // seconds left in the trick being done
    let trickIndex = 0;
    let airPoints = 0; // tricks finished this jump
    let tumble = 0;
    let hearts = HEARTS;
    let hurt = 0;
    let speed = START_SPEED;
    let distance = 0;
    let coins = 0;
    let gates = 0;
    let tricks = 0;
    let t = 0;
    let nextHazard = 260;
    let nextFeature = 520;
    let nextCoins = 380;
    const things: Thing[] = [];
    const trail: { x: number; y: number }[] = [];
    let last = performance.now();
    let raf = 0;
    let lastHud = '';

    const score = () => Math.floor(distance / 40) + coins * 10 + gates * 15 + tricks;
    const pushHud = () => {
      const key = `${score()}:${hearts}`;
      if (key !== lastHud) {
        lastHud = key;
        setHud({ score: score(), hearts, started: true });
      }
    };
    startRef.current = (g: Gear) => {
      if (started) return;
      gearNow = g;
      started = true;
      setHud((h) => ({ ...h, started: true }));
    };

    const hit = (what: string) => {
      if (hurt > 0 || over) return;
      hearts--;
      hurt = HURT_SECONDS;
      tumble = 0.6;
      speed = Math.max(START_SPEED, speed * 0.75);
      fx.label(x, PET_Y - PET_SIZE, what, '#F15BB5');
      if (hearts <= 0) {
        over = true;
        pushHud();
        setTimeout(() => onEndRef.current(score()), 1100);
      }
    };

    const doTrick = () => {
      if (!started || over || air <= 0 || trick > 0) return;
      trick = TRICK_SECONDS;
      trickIndex = Math.floor(Math.random() * TRICKS.length);
    };

    const freeX = (r: number) => {
      // Somewhere on the slope that isn't right on top of a gate or jump just placed.
      for (let tries = 0; tries < 8; tries++) {
        const cand = EDGE + r + Math.random() * (W - 2 * (EDGE + r));
        const near = things.some((o) => (o.kind === 'gate' || o.kind === 'ramp') && o.y > H - 80 && Math.abs(o.x - cand) < GATE_HALF + r + 30);
        if (!near) return cand;
      }
      return null;
    };

    const spawn = (dy: number) => {
      nextFeature -= dy;
      if (nextFeature <= 0) {
        const gx = EDGE + GATE_HALF + 20 + Math.random() * (W - 2 * (EDGE + GATE_HALF + 20));
        if (Math.random() < 0.6) things.push({ kind: 'gate', x: gx, y: H + 40, r: 0, done: false });
        else things.push({ kind: 'ramp', x: gx, y: H + 40, r: 0, done: false });
        nextFeature = 520 + Math.random() * 420;
      }
      nextHazard -= dy;
      if (nextHazard <= 0) {
        const roll = Math.random();
        const kind: ThingKind = roll < 0.55 ? 'tree' : roll < 0.8 ? 'rock' : 'snowman';
        const r = kind === 'tree' ? 22 : kind === 'rock' ? 18 : 20;
        const hx = freeX(r);
        if (hx !== null) things.push({ kind, x: hx, y: H + 40, r, done: false });
        // Busier as you speed up, but never a wall.
        nextHazard = Math.max(110, 260 - speed * 0.12) + Math.random() * 160;
      }
      nextCoins -= dy;
      if (nextCoins <= 0) {
        const cx = freeX(14);
        if (cx !== null) {
          const n = 3 + Math.floor(Math.random() * 3);
          const drift = (Math.random() - 0.5) * 60;
          for (let i = 0; i < n; i++) things.push({ kind: 'coin', x: Math.max(EDGE + 14, Math.min(W - EDGE - 14, cx + drift * i)), y: H + 40 + i * 46, r: 14, done: false });
        }
        nextCoins = 420 + Math.random() * 480;
      }
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      if (started && !over) {
        speed = Math.min(MAX_SPEED, speed + ACCEL * dt);
        const dy = speed * dt;
        distance += dy;
        if (hurt > 0) hurt -= dt;
        if (tumble > 0) tumble -= dt;

        // Steering (not while tumbling or in the air: you're committed once you jump).
        const g = GEAR[gearNow];
        if (tumble <= 0 && air <= 0) {
          let dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          if (input.pointerX !== null) dir = Math.max(-1, Math.min(1, (input.pointerX - x) / 60));
          vx += dir * g.steer * dt;
        }
        vx -= vx * Math.min(1, dt * 3.2);
        vx = Math.max(-MAX_SIDE_SPEED, Math.min(MAX_SIDE_SPEED, vx));
        x += vx * dt;
        if (x < EDGE) {
          x = EDGE;
          vx = Math.abs(vx) * 0.3;
        }
        if (x > W - EDGE) {
          x = W - EDGE;
          vx = -Math.abs(vx) * 0.3;
        }

        // Air time and tricks.
        if (trick > 0) {
          trick -= dt;
          if (trick <= 0 && air > 0) {
            const tr = TRICKS[trickIndex]!;
            const pts = Math.round(tr.points * g.trickScale);
            airPoints += pts;
            fx.label(x, PET_Y - PET_SIZE - 20, `${tr.name}! +${pts}`, '#FFD23F');
          }
        }
        if (air > 0) {
          air -= dt;
          if (air <= 0) {
            if (trick > 0) {
              trick = 0;
              airPoints = 0;
              hit('Tumble!');
            } else {
              tricks += airPoints + 10;
              fx.label(x, PET_Y - PET_SIZE, airPoints ? `Landed! +${airPoints + 10}` : '+10 Air!', '#5BC8F5');
              if (airPoints) fx.burst(x, PET_Y - 20, '#B4F5D6');
            }
            airPoints = 0;
          }
        }

        spawn(dy);
        for (const th of things) th.y -= dy;
        for (const p of trail) p.y -= dy;
        if (air <= 0) trail.push({ x, y: PET_Y + 6 });
        while (trail.length && trail[0]!.y < -10) trail.shift();
        while (things.length && things[0]!.y < -80) things.shift();

        for (const th of things) {
          if (th.done) continue;
          if (th.kind === 'gate') {
            if (th.y <= PET_Y) {
              th.done = true;
              if (Math.abs(x - th.x) < GATE_HALF - 6) {
                gates++;
                fx.label(th.x, PET_Y - PET_SIZE, '+15 Nice!', '#3DDC97');
                fx.burst(th.x, PET_Y - 10, '#3DDC97');
              }
            }
            continue;
          }
          if (th.kind === 'ramp') {
            if (th.y <= PET_Y + 10 && th.y > PET_Y - 30 && Math.abs(x - th.x) < 50 && air <= 0) {
              th.done = true;
              air = AIR_SECONDS * (0.85 + speed / MAX_SPEED * 0.3);
              airPoints = 0;
            }
            continue;
          }
          const dx = th.x - x;
          const dyc = th.y - (PET_Y - 4);
          const reach = th.r + PET_SIZE * 0.28;
          if (dx * dx + dyc * dyc > reach * reach) continue;
          if (th.kind === 'coin') {
            th.done = true;
            coins++;
            fx.burst(th.x, th.y);
          } else if (air <= 0 && hurt <= 0) {
            th.done = true;
            hit(th.kind === 'tree' ? 'Bonk!' : th.kind === 'rock' ? 'Ouch!' : 'Poof!');
          }
        }
        pushHud();
      }

      draw(dt);
      raf = requestAnimationFrame(step);
    };

    const draw = (dt: number) => {
      const snow = ctx.createLinearGradient(0, 0, 0, H);
      snow.addColorStop(0, '#F4FAFF');
      snow.addColorStop(1, '#DCEEFF');
      ctx.fillStyle = snow;
      ctx.fillRect(0, 0, W, H);
      // Little bumps in the snow, scrolling up.
      ctx.fillStyle = 'rgba(150,190,230,0.35)';
      for (let i = 0; i < 26; i++) {
        const bx = (i * 293) % W;
        const by = ((((i * 167 - distance) % (H + 40)) + H + 40) % (H + 40)) - 20;
        ctx.beginPath();
        ctx.ellipse(bx, by, 14, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Ski tracks.
      if (trail.length > 1) {
        ctx.strokeStyle = 'rgba(120,160,210,0.45)';
        ctx.lineWidth = gearNow === 'board' ? 9 : 3;
        for (const off of gearNow === 'board' ? [0] : [-7, 7]) {
          ctx.beginPath();
          trail.forEach((p, i) => (i ? ctx.lineTo(p.x + off, p.y) : ctx.moveTo(p.x + off, p.y)));
          ctx.stroke();
        }
      }
      // Trees along both edges (scenery).
      for (let i = 0; i < 8; i++) {
        const ty = ((((i * 70 - distance) % (H + 80)) + H + 80) % (H + 80)) - 20;
        pine(ctx, 18, ty, 0.8);
        pine(ctx, W - 18, ty + 35, 0.8);
      }

      // Things, back to front so lower ones overlap higher ones.
      for (const th of things) if (th.kind === 'ramp' || th.kind === 'gate') drawFeature(ctx, th, t);
      for (const th of things) {
        if (th.done && th.kind !== 'tree' && th.kind !== 'rock' && th.kind !== 'snowman') continue;
        if (th.kind === 'coin') drawCoin(ctx, art.coin, th.x, th.y + Math.sin(t * 5 + th.y / 40) * 3, 28);
      }

      // The pet (drawn before obstacles below it so trees in front overlap).
      const blink = hurt > 0 && Math.floor(t * 12) % 2 === 0;
      const lift = air > 0 ? Math.sin(Math.min(1, 1 - air / AIR_SECONDS) * Math.PI) : 0;
      if (air > 0) {
        ctx.fillStyle = 'rgba(42,35,80,0.18)';
        ctx.beginPath();
        ctx.ellipse(x, PET_Y + 10, 26 - lift * 8, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const th of things) if (th.y < PET_Y && isHazard(th)) drawHazard(ctx, th);
      if (!blink) drawRider(ctx, art.pet, gearNow, x, PET_Y - lift * 34, vx, 1 + lift * 0.25, trick > 0 ? trickIndex : -1, trick / TRICK_SECONDS, tumble > 0 ? tumble : 0, over);
      for (const th of things) if (th.y >= PET_Y && isHazard(th)) drawHazard(ctx, th);

      fx.draw(ctx, dt);
      if (over) bigText(ctx, 'Wipeout!', W / 2, 110);
    };

    const keyDir: Record<string, 'left' | 'right'> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
    const keyDown = (e: KeyboardEvent) => {
      const k = keyDir[e.code];
      if (k) {
        e.preventDefault();
        input[k] = true;
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          if (!started) startRef.current(gearNow);
          else doTrick();
        }
      }
    };
    const keyUp = (e: KeyboardEvent) => {
      const k = keyDir[e.code];
      if (k) input[k] = false;
    };
    const toCanvasX = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return ((e.clientX - rect.left) / rect.width) * W;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!started) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      // In the air, a tap is a trick; on the snow, holding steers toward your finger.
      if (air > 0) doTrick();
      else input.pointerX = toCanvasX(e);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (input.pointerX !== null) input.pointerX = toCanvasX(e);
    };
    const onPointerUp = () => (input.pointerX = null);
    const release = () => Object.assign(input, { left: false, right: false, pointerX: null });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', release);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      startRef.current = () => {};
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', release);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    };
  }, [manifest, catalog, pet]);

  return (
    <div className="arcade">
      <div className="arcade__hud">
        <span className="hud-pill">Score {hud.score.toLocaleString()}</span>
        <span className="hud-pill hud-pill--berry" aria-label={`${hud.hearts} hearts left`}>
          {Array.from({ length: HEARTS }, (_, i) => (
            <span key={i} style={{ opacity: i < hud.hearts ? 1 : 0.25 }}>
              <HeartIcon size={18} />
            </span>
          ))}
        </span>
        {hud.started && <span className="hud-pill hud-pill--mint">{GEAR[gear].label}</span>}
      </div>
      <div className="arcade__stage">
        <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--slope" />
        {!hud.started && (
          <div className="arcade__overlay snow-pick">
            <span>Skis or snowboard?</span>
            <span className="snow-pick__buttons">
              <button className={`btn btn--big ${gear === 'skis' ? 'btn--sun' : 'btn--plain'}`} onClick={() => pick('skis')}>
                Skis
              </button>
              <button className={`btn btn--big ${gear === 'board' ? 'btn--sun' : 'btn--plain'}`} onClick={() => pick('board')}>
                Snowboard
              </button>
            </span>
            <small>
              Skis turn faster. Snowboards score more for tricks.
              <br />
              Left and Right to steer. On a jump, press Space for tricks, and finish before you land!
            </small>
          </div>
        )}
      </div>
    </div>
  );
}

const isHazard = (th: Thing) => th.kind === 'tree' || th.kind === 'rock' || th.kind === 'snowman';

function pine(ctx: CanvasRenderingContext2D, x: number, y: number, s = 1) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.fillStyle = '#8B5E3C';
  ctx.fillRect(x - 4 * s, y + 8 * s, 8 * s, 12 * s);
  ctx.fillStyle = '#2E9E6A';
  for (let i = 0; i < 3; i++) {
    const w = (26 - i * 6) * s;
    const top = y - (10 + i * 12) * s;
    ctx.beginPath();
    ctx.moveTo(x, top - 14 * s);
    ctx.lineTo(x + w, top + 18 * s);
    ctx.lineTo(x - w, top + 18 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(x, y - 48 * s);
  ctx.lineTo(x + 7 * s, y - 38 * s);
  ctx.lineTo(x - 7 * s, y - 38 * s);
  ctx.fill();
}

function drawHazard(ctx: CanvasRenderingContext2D, th: Thing) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  if (th.kind === 'tree') pine(ctx, th.x, th.y - 8);
  else if (th.kind === 'rock') {
    ctx.fillStyle = '#9AA1B8';
    ctx.beginPath();
    ctx.ellipse(th.x, th.y, 22, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(th.x - 3, th.y - 9, 13, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#FFFFFF';
    for (const [dy, r] of [[6, 17], [-16, 12]] as const) {
      ctx.beginPath();
      ctx.arc(th.x, th.y + dy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(th.x - 4, th.y - 19, 2, 0, Math.PI * 2);
    ctx.arc(th.x + 4, th.y - 19, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FF8C42';
    ctx.beginPath();
    ctx.moveTo(th.x, th.y - 15);
    ctx.lineTo(th.x + 10, th.y - 13);
    ctx.lineTo(th.x, th.y - 11);
    ctx.fill();
    ctx.fillStyle = '#E5484D';
    ctx.fillRect(th.x - 11, th.y - 6, 22, 5);
  }
}

function drawFeature(ctx: CanvasRenderingContext2D, th: Thing, t: number) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  if (th.kind === 'ramp') {
    ctx.fillStyle = '#BFE3FF';
    ctx.beginPath();
    ctx.moveTo(th.x - 50, th.y + 14);
    ctx.lineTo(th.x - 40, th.y - 14);
    ctx.lineTo(th.x + 40, th.y - 14);
    ctx.lineTo(th.x + 50, th.y + 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(th.x - 38, th.y - 12, 76, 8);
    ctx.fillStyle = '#FF8C42';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(th.x + i * 22, th.y + 8);
      ctx.lineTo(th.x + i * 22 + 7, th.y);
      ctx.lineTo(th.x + i * 22 - 7, th.y);
      ctx.fill();
    }
    return;
  }
  // A gate: two flags. Pass between them.
  const color = th.done ? '#B4F5D6' : Math.floor(th.x) % 2 ? '#E5484D' : '#5BC8F5';
  for (const side of [-1, 1]) {
    const fx = th.x + side * GATE_HALF;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, th.y + 12);
    ctx.lineTo(fx, th.y - 30);
    ctx.stroke();
    ctx.fillStyle = color;
    const wave = Math.sin(t * 6 + side) * 3;
    ctx.beginPath();
    ctx.moveTo(fx, th.y - 30);
    ctx.lineTo(fx + side * 22, th.y - 23 + wave);
    ctx.lineTo(fx, th.y - 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawRider(
  ctx: CanvasRenderingContext2D,
  pet: HTMLImageElement | null,
  gear: Gear,
  x: number,
  y: number,
  vx: number,
  scale: number,
  trickIndex: number,
  trickT: number,
  tumble: number,
  over: boolean,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  let rot = Math.max(-0.35, Math.min(0.35, vx / 1000));
  let squash = 1;
  if (trickIndex === 0) rot += (1 - trickT) * Math.PI * 2; // spin
  if (trickIndex === 2) squash = Math.cos((1 - trickT) * Math.PI * 2); // flip (seen from behind)
  if (tumble > 0) rot += tumble * 12;
  if (over) rot = 1.4;
  ctx.rotate(rot);
  ctx.scale(1, squash || 0.05);
  // Gear under the pet's feet.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  const grab = trickIndex === 1 ? Math.sin((1 - trickT) * Math.PI) * 10 : 0;
  if (gear === 'skis') {
    ctx.fillStyle = '#E5484D';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(side * 11 - 4, -18 - grab, 8, 44, 4);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#9B5DE5';
    ctx.beginPath();
    ctx.roundRect(-30, -2 - grab, 60, 14, 7);
    ctx.fill();
    ctx.stroke();
  }
  if (pet) ctx.drawImage(pet, -PET_SIZE / 2, -PET_SIZE + 6, PET_SIZE, PET_SIZE);
  ctx.restore();
}
