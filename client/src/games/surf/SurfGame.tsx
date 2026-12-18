// Wave Rider: your pet surfs along a wave. Ride up and down the wave face (Up/Down, or hold the
// screen to rise and let go to drop). Ride up off the top of the wave to fly into the air, and
// hold Space (or keep holding the screen) to spin. Land upright for trick points; land upside
// down and you wipe out. Rocks, logs and jellyfish in the water, and seagulls in the air, cost
// a heart. Three hearts per round.
//
// Score = distance / 40 + 10 per shell + 10 per coin + trick points (50 per full spin, 10 for air).
import { useEffect, useRef, useState } from 'react';
import type { PetDTO } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { useManifest } from '../../art/manifest.ts';
import { HeartIcon } from '../../components/Icons.tsx';
import { bigText, drawCoin, INK, loadGameArt, makeEffects, setupCanvas, wrapAngle } from '../kit.ts';

const W = 800;
const H = 320;
/** Where the board can ride: from the lip of the wave down to the bottom of the face. */
const LIP_Y = 140;
const BOTTOM_Y = 292;
const HORIZON_Y = 108;
const PET_X = 190;
const PET_SIZE = 66;
const RIDE_ACCEL = 1500; // px/s^2 pushing up or down the face
const WAVE_PULL = 380; // the wave slowly pulls you down when you aren't pushing
const MAX_RIDE_SPEED = 420;
const LAUNCH_SPEED = 160; // going up faster than this at the lip launches you into the air
const GRAVITY = 1500;
const SPIN_SPEED = 9; // radians per second while spinning
const LAND_TOLERANCE = 0.75; // radians away from upright that still counts as a clean landing
const START_SPEED = 300;
const MAX_SPEED = 680;
const ACCEL = 8;
const HEARTS = 3;
const HURT_SECONDS = 1.4;

type ThingKind = 'rock' | 'log' | 'jelly' | 'gull' | 'shell' | 'coin';
interface Thing {
  kind: ThingKind;
  x: number;
  y: number;
  r: number;
  taken: boolean;
  t: number;
}

interface Props {
  pet: PetDTO | undefined;
  onEnd: (score: number) => void;
}

export function SurfGame({ pet, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const [hud, setHud] = useState({ score: 0, hearts: HEARTS, started: false });
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !manifest || !catalog) return;
    const ctx = setupCanvas(canvas, W, H);
    const art = loadGameArt(manifest, catalog, pet);
    const fx = makeEffects();

    const input = { up: false, down: false, spin: false, pointer: false };
    let started = false;
    let over = false;
    let y = BOTTOM_Y - 40; // the bottom of the board
    let vy = 0;
    let air = false;
    let angle = 0; // board rotation; 0 = upright
    let spun = 0; // radians spun this jump
    let hearts = HEARTS;
    let hurt = 0;
    let speed = START_SPEED;
    let distance = 0;
    let shells = 0;
    let coins = 0;
    let tricks = 0;
    let t = 0;
    let nextHazard = 600;
    let nextGoodie = 400;
    const things: Thing[] = [];
    let last = performance.now();
    let raf = 0;
    let lastHud = '';

    const score = () => Math.floor(distance / 40) + (shells + coins) * 10 + tricks;
    const pushHud = () => {
      const key = `${score()}:${hearts}`;
      if (key !== lastHud) {
        lastHud = key;
        setHud({ score: score(), hearts, started: true });
      }
    };
    const begin = () => {
      if (started) return;
      started = true;
      setHud((h) => ({ ...h, started: true }));
    };

    const hit = (what: string) => {
      if (hurt > 0 || over) return;
      hearts--;
      hurt = HURT_SECONDS;
      fx.label(PET_X, y - PET_SIZE - 10, what, '#F15BB5');
      if (hearts <= 0) {
        over = true;
        pushHud();
        setTimeout(() => onEndRef.current(score()), 1100);
      }
    };

    const spawn = (dx: number) => {
      nextHazard -= dx;
      if (nextHazard <= 0) {
        const roll = Math.random();
        // Seagulls only once you're fast enough to be jumping a lot.
        if (roll < 0.22 && speed > 380) things.push({ kind: 'gull', x: W + 40, y: 55 + Math.random() * 55, r: 18, taken: false, t: Math.random() * 6 });
        else if (roll < 0.5) things.push({ kind: 'rock', x: W + 40, y: BOTTOM_Y - 10 - Math.random() * 30, r: 22, taken: false, t: 0 });
        else if (roll < 0.75) things.push({ kind: 'log', x: W + 40, y: LIP_Y + 45 + Math.random() * 70, r: 20, taken: false, t: 0 });
        else things.push({ kind: 'jelly', x: W + 40, y: LIP_Y + 20 + Math.random() * 110, r: 17, taken: false, t: Math.random() * 6 });
        nextHazard = 300 + Math.random() * 360 + speed * 0.4;
      }
      nextGoodie -= dx;
      if (nextGoodie <= 0) {
        const inAir = Math.random() < 0.35;
        const count = 2 + Math.floor(Math.random() * 3);
        const baseY = inAir ? 50 + Math.random() * 60 : LIP_Y + 25 + Math.random() * 110;
        for (let i = 0; i < count; i++) {
          things.push({ kind: inAir ? 'coin' : 'shell', x: W + 30 + i * 42, y: baseY + (inAir ? -Math.sin((i / (count - 1)) * Math.PI) * 18 : 0), r: 15, taken: false, t: i });
        }
        nextGoodie = 420 + Math.random() * 520;
      }
    };

    const land = () => {
      air = false;
      vy = Math.max(vy, 0) * 0.3;
      const off = Math.abs(wrapAngle(angle));
      const spins = Math.round(spun / (Math.PI * 2));
      if (off > LAND_TOLERANCE) {
        fx.label(PET_X, y - PET_SIZE, 'Wipeout!', '#F15BB5');
        hurt = 0;
        hit('Splash!');
      } else {
        const points = 10 + spins * 50;
        tricks += points;
        const name = spins >= 2 ? `${spins}x Spin!` : spins === 1 ? 'Spin!' : 'Air!';
        fx.label(PET_X, y - PET_SIZE - 6, `+${points} ${name}`, spins ? '#FFD23F' : '#5BC8F5');
        if (spins) fx.burst(PET_X, y - PET_SIZE / 2);
      }
      angle = 0;
      spun = 0;
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      if (started && !over) {
        speed = Math.min(MAX_SPEED, speed + ACCEL * dt);
        const dx = speed * dt;
        distance += dx;
        if (hurt > 0) hurt -= dt;

        const rising = input.up || input.pointer;
        if (air) {
          vy += GRAVITY * dt;
          y += vy * dt;
          if (input.spin || input.pointer) {
            angle -= SPIN_SPEED * dt;
            spun += SPIN_SPEED * dt;
          } else {
            // Let go: the board settles toward the nearest upright, but only slowly.
            const off = wrapAngle(angle);
            angle -= off * Math.min(1, dt * 4);
          }
          if (y >= LIP_Y && vy > 0) {
            y = LIP_Y;
            land();
          }
        } else {
          const push = rising ? -RIDE_ACCEL : input.down ? RIDE_ACCEL : WAVE_PULL;
          vy = Math.max(-MAX_RIDE_SPEED, Math.min(MAX_RIDE_SPEED, vy + push * dt));
          y += vy * dt;
          if (y <= LIP_Y) {
            if (vy < -LAUNCH_SPEED) {
              air = true;
              vy = Math.min(vy * 1.55, -520);
              y = LIP_Y - 1;
              spun = 0;
            } else {
              y = LIP_Y;
              vy = 0;
            }
          }
          if (y >= BOTTOM_Y) {
            y = BOTTOM_Y;
            vy = 0;
          }
          angle = Math.max(-0.45, Math.min(0.45, vy / 900));
        }

        spawn(dx);
        for (const th of things) th.x -= dx * (th.kind === 'gull' ? 1.25 : 1);
        while (things.length && things[0]!.x < -80) things.shift();

        // Collisions: the pet's middle against each thing.
        const cx = PET_X;
        const cy = y - PET_SIZE * 0.45;
        for (const th of things) {
          if (th.taken) continue;
          const reach = th.r + PET_SIZE * 0.3;
          if ((th.x - cx) ** 2 + (th.y - cy) ** 2 > reach * reach) continue;
          if (th.kind === 'shell' || th.kind === 'coin') {
            th.taken = true;
            if (th.kind === 'shell') shells++;
            else coins++;
            fx.burst(th.x, th.y, th.kind === 'shell' ? '#FFB3DF' : '#FFD23F');
          } else if (hurt <= 0) {
            th.taken = true;
            hit(th.kind === 'gull' ? 'Squawk!' : th.kind === 'jelly' ? 'Zap!' : 'Bonk!');
          }
        }
        pushHud();
      }

      draw(dt);
      raf = requestAnimationFrame(step);
    };

    const draw = (dt: number) => {
      // Sky, sun, far sea.
      const sky = ctx.createLinearGradient(0, 0, 0, HORIZON_Y);
      sky.addColorStop(0, '#9FDCFF');
      sky.addColorStop(1, '#E6F7FF');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, HORIZON_Y);
      ctx.fillStyle = '#FFF2A8';
      ctx.beginPath();
      ctx.arc(680, 46, 26, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        const cx = ((((i * 300 - distance * 0.06) % (W + 200)) + W + 200) % (W + 200)) - 100;
        cloud(ctx, cx, 30 + (i % 2) * 26);
      }
      ctx.fillStyle = '#4FB3E0';
      ctx.fillRect(0, HORIZON_Y, W, LIP_Y - HORIZON_Y);

      // The wave face, from the lip down.
      const face = ctx.createLinearGradient(0, LIP_Y - 14, 0, H);
      face.addColorStop(0, '#7FE3E8');
      face.addColorStop(0.45, '#33B6D6');
      face.addColorStop(1, '#1D7FB8');
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 10) ctx.lineTo(x, lipAt(x, distance));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
      // Streaks running along the face.
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 9; i++) {
        const sy = LIP_Y + 26 + i * 16;
        const len = 60 + (i % 3) * 30;
        const sx = ((((i * 137 - distance * (0.9 + i * 0.03)) % (W + len)) + W + len) % (W + len)) - len;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + len, sy);
        ctx.stroke();
      }
      // Foam on the lip.
      ctx.fillStyle = '#FFFFFF';
      for (let x = -(distance % 24); x < W + 24; x += 24) {
        ctx.beginPath();
        ctx.arc(x, lipAt(x, distance) - 2, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      // The breaking white water chasing you from the left.
      const curl = ctx.createLinearGradient(0, 0, 110, 0);
      curl.addColorStop(0, 'rgba(255,255,255,0.95)');
      curl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = curl;
      ctx.fillRect(0, LIP_Y - 20, 110, H - LIP_Y + 20);

      // Things in the water and the air.
      for (const th of things) {
        if (th.taken) continue;
        drawThing(ctx, th, t, art.coin);
      }

      // The pet on its board.
      const blink = hurt > 0 && Math.floor(t * 12) % 2 === 0;
      if (!blink) {
        ctx.save();
        const bob = started && !air && !over ? Math.sin(t * 8) * 1.5 : 0;
        ctx.translate(PET_X, y + bob);
        ctx.rotate(angle + (over ? -1.2 : 0));
        // board
        ctx.fillStyle = '#FF8C42';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, -4, PET_SIZE * 0.72, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFF1B8';
        ctx.fillRect(-PET_SIZE * 0.5, -6, PET_SIZE, 3);
        if (art.pet) ctx.drawImage(art.pet, -PET_SIZE / 2, -PET_SIZE - 6, PET_SIZE, PET_SIZE);
        ctx.restore();
        // Spray behind the board while riding.
        if (started && !air && !over) {
          ctx.fillStyle = 'rgba(255,255,255,0.8)';
          for (let i = 0; i < 4; i++) {
            const a = t * 20 + i * 1.7;
            ctx.beginPath();
            ctx.arc(PET_X - PET_SIZE * 0.7 - i * 9, y - 4 - Math.abs(Math.sin(a)) * 10, 4 - i * 0.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      fx.draw(ctx, dt);
      if (over) bigText(ctx, 'Wipeout!', W / 2, 120);
    };

    const keys: Record<string, 'up' | 'down' | 'spin'> = {
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      Space: 'spin',
    };
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      const k = keys[e.code];
      if (!k) return;
      e.preventDefault();
      input[k] = down;
      if (down) begin();
    };
    const keyDown = onKey(true);
    const keyUp = onKey(false);
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      input.pointer = true;
      begin();
    };
    const onPointerUp = () => (input.pointer = false);
    const release = () => Object.assign(input, { up: false, down: false, spin: false, pointer: false });
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', release);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', release);
      canvas.removeEventListener('pointerdown', onPointerDown);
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
      </div>
      <div className="arcade__stage">
        <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--wide" />
        {!hud.started && (
          <div className="arcade__overlay">
            Up and Down to ride the wave!
            <br />
            <small>
              Zoom up off the top to fly, and hold Space to spin. Land on your board!
              <br />
              On a tablet: hold to go up and spin, let go to drop.
            </small>
          </div>
        )}
      </div>
    </div>
  );
}

/** The wave's lip, with a gentle ripple. */
function lipAt(x: number, distance: number) {
  return LIP_Y - 6 + Math.sin((x + distance) / 70) * 3;
}

function drawThing(ctx: CanvasRenderingContext2D, th: Thing, t: number, coin: HTMLImageElement | null) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  switch (th.kind) {
    case 'rock': {
      ctx.fillStyle = '#8A8FA8';
      ctx.beginPath();
      ctx.moveTo(th.x - 26, th.y + 12);
      ctx.lineTo(th.x - 16, th.y - 14);
      ctx.lineTo(th.x + 4, th.y - 22);
      ctx.lineTo(th.x + 24, th.y - 6);
      ctx.lineTo(th.x + 26, th.y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(th.x - 30, th.y + 8, 60, 6);
      break;
    }
    case 'log': {
      const bob = Math.sin(t * 3 + th.x / 50) * 3;
      ctx.fillStyle = '#B07A55';
      ctx.beginPath();
      ctx.roundRect(th.x - 30, th.y - 9 + bob, 60, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E6C29A';
      ctx.beginPath();
      ctx.ellipse(th.x + 26, th.y + bob, 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'jelly': {
      const bob = Math.sin(t * 4 + th.t) * 5;
      ctx.fillStyle = 'rgba(241,91,181,0.85)';
      ctx.beginPath();
      ctx.arc(th.x, th.y + bob, 16, Math.PI, 0);
      ctx.lineTo(th.x + 16, th.y + bob + 4);
      ctx.lineTo(th.x - 16, th.y + bob + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        ctx.moveTo(th.x + i * 8, th.y + bob + 4);
        ctx.quadraticCurveTo(th.x + i * 8 + Math.sin(t * 6 + i) * 5, th.y + bob + 14, th.x + i * 8, th.y + bob + 22);
      }
      ctx.stroke();
      break;
    }
    case 'gull': {
      const flap = Math.sin(t * 10 + th.t) * 8;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(th.x, th.y, 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(th.x - 4, th.y - 2);
      ctx.quadraticCurveTo(th.x + 2, th.y - 14 - flap, th.x + 14, th.y - 10 - flap);
      ctx.moveTo(th.x - 4, th.y - 2);
      ctx.quadraticCurveTo(th.x - 12, th.y - 14 - flap, th.x - 22, th.y - 8 - flap);
      ctx.stroke();
      ctx.fillStyle = '#FFB000';
      ctx.beginPath();
      ctx.moveTo(th.x - 14, th.y - 1);
      ctx.lineTo(th.x - 22, th.y + 2);
      ctx.lineTo(th.x - 14, th.y + 4);
      ctx.fill();
      break;
    }
    case 'shell': {
      const bob = Math.sin(t * 5 + th.t) * 3;
      ctx.fillStyle = '#FFB3DF';
      ctx.beginPath();
      ctx.moveTo(th.x, th.y + 10 + bob);
      ctx.arc(th.x, th.y + 2 + bob, 13, Math.PI * 1.05, Math.PI * 1.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(th.x, th.y + 10 + bob);
        ctx.lineTo(th.x + i * 5, th.y - 8 + bob + Math.abs(i) * 2);
      }
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    }
    case 'coin':
      drawCoin(ctx, coin, th.x, th.y + Math.sin(t * 5 + th.t) * 4);
      break;
  }
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.arc(x + 18, y - 8, 18, 0, Math.PI * 2);
  ctx.arc(x + 38, y, 14, 0, Math.PI * 2);
  ctx.rect(x, y, 38, 14);
  ctx.fill();
}
