// Pet Soccer: a 1-on-1 match against a computer pet. The pitch has boards all round, so the
// ball bounces back into play (no throw-ins). Arrow keys / WASD run and Space kicks. On a
// touch screen, hold a finger where you want to run, then tap Kick, or tap near the ball to
// kick it toward that spot. The computer runs a bit faster when you're well ahead and a bit
// slower when it's ahead, so matches stay close. Each side also has a goalie that the
// computer moves for you. The server only sees the final score.
import { useEffect, useRef, useState } from 'react';
import { SOCCER, type PetDTO } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { assetUrl, useManifest } from '../../art/manifest.ts';
import { loadImage, loadPetImage } from '../../art/petImage.ts';
import { banner, BERRY, drawBall, drawRunner, drawYouArrow, setupCanvas, SUN } from './draw.ts';

const { W, H, PL, PR, PT, PB, CX, CY, GOAL_HALF, GOAL_DEPTH, POST_R, BALL_R, PET_R, KEEPER_R, KEEPER_X } = SOCCER;
/** How close a pet's feet must be to the ball to kick it. */
const REACH = PET_R + BALL_R + 22;
/** Goalies slide up and down just in front of their goal line. */
const KEEPER_SPEED = 115;

const PLAYER_SPEED = 255;
const CPU_SPEED = 190;
/** How far from goal the computer starts shooting. */
const CPU_SHOOT_RANGE = 300;
/** Out of range, the computer dribbles with little taps toward the goal. */
const CPU_TAP_SPEED = 280;
/** The computer waits this long at each kickoff, so you get the first touch. */
const CPU_KICKOFF_WAIT = 0.6;
const KICK_SPEED = 660;
const BALL_FRICTION = 1.15;
const BOUNCE = 0.7;
const GRAVITY = 1100;
const COUNTDOWN = 2.4;
const GOAL_PAUSE = 2.2;
const FULL_TIME_PAUSE = 2;

interface Vec {
  x: number;
  y: number;
}
interface Runner extends Vec {
  vx: number;
  vy: number;
  facing: 1 | -1;
  /** Seconds left of the little hop after a kick. */
  kickT: number;
}
type Side = 'you' | 'cpu';
type Phase = 'countdown' | 'play' | 'goal' | 'over';

const ZERO: Vec = { x: 0, y: 0 };
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clampToPitch = (p: Vec): Vec => ({ x: clamp(p.x, PL + 14, PR - 14), y: clamp(p.y, PT + 6, PB - 4) });

interface Props {
  seed: number;
  pet: PetDTO | undefined;
  matchSeconds: number;
  onEnd: (scored: number, conceded: number) => void;
}

export function SoccerGame({ seed, pet, matchSeconds, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const [hud, setHud] = useState({ you: 0, cpu: 0, seconds: matchSeconds });
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const kickRef = useRef(() => {});
  // Read through a ref so a background refetch of pets or the catalog can't restart the match.
  const looksRef = useRef({ manifest, catalog, pet });
  looksRef.current = { manifest, catalog, pet };
  const ready = !!manifest && !!catalog;

  useEffect(() => {
    const canvas = canvasRef.current;
    const { manifest, catalog, pet } = looksRef.current;
    if (!canvas || !manifest || !catalog) return;
    const { ctx, pitch } = setupCanvas(canvas);

    // Your pet, and a computer pet of a different species picked from the round's seed.
    const yourColor = (pet && catalog.color(pet.colorId)) ?? catalog.colors[0]!;
    const pool = catalog.species.filter((s) => s.id !== pet?.speciesId);
    const rivalSpecies = pool[seed % pool.length] ?? catalog.species[0]!;
    const rivalColor = catalog.colors[Math.floor(seed / 97) % catalog.colors.length] ?? yourColor;
    let youImg: HTMLImageElement | null = null;
    let cpuImg: HTMLImageElement | null = null;
    let ballImg: HTMLImageElement | null = null;
    void loadPetImage(manifest, pet?.speciesId ?? catalog.species[0]!.id, yourColor).then((img) => (youImg = img));
    void loadPetImage(manifest, rivalSpecies.id, rivalColor).then((img) => (cpuImg = img));
    const ballArt = manifest.games.soccer?.ball;
    if (ballArt) void loadImage(assetUrl(ballArt)).then((img) => (ballImg = img));

    const you: Runner = { x: 0, y: 0, vx: 0, vy: 0, facing: 1, kickT: 0 };
    const cpu: Runner = { x: 0, y: 0, vx: 0, vy: 0, facing: -1, kickT: 0 };
    const yourKeeper: Runner = { x: PL + KEEPER_X, y: CY, vx: 0, vy: 0, facing: 1, kickT: 0 };
    const cpuKeeper: Runner = { x: PR - KEEPER_X, y: CY, vx: 0, vy: 0, facing: -1, kickT: 0 };
    const ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
    const score = { you: 0, cpu: 0 };
    let phase: Phase = 'countdown';
    let pause = COUNTDOWN;
    let clockLeft = matchSeconds;
    let lastScorer: Side = 'you';
    let goFlash = 0;
    let cpuCooldown = 0;
    let cpuWait = CPU_KICKOFF_WAIT;
    let cpuAim = 0;
    let t = 0;
    let ended = false;
    let shown = { you: 0, cpu: 0, seconds: matchSeconds };

    const keys = new Set<string>();
    let moveTarget: Vec | null = null;
    let held = false;
    let downAt = 0;
    let downPos: Vec = ZERO;
    /** A kick press stays "live" for a moment, so pressing just before reaching the ball still works. */
    let kickBuffer = 0;
    /** Where a tap-to-kick was aimed. */
    let kickAt: Vec | null = null;

    /** The side that just let a goal in starts a little closer to the ball. */
    const kickoff = (conceded: Side | null) => {
      Object.assign(ball, { x: CX, y: CY, z: 0, vx: 0, vy: 0, vz: 0 });
      Object.assign(you, { x: CX - (conceded === 'you' ? 70 : 120), y: CY, vx: 0, vy: 0, facing: 1 });
      Object.assign(cpu, { x: CX + (conceded === 'cpu' ? 70 : 120), y: CY, vx: 0, vy: 0, facing: -1 });
      yourKeeper.y = CY;
      cpuKeeper.y = CY;
      moveTarget = null;
      cpuWait = CPU_KICKOFF_WAIT;
    };
    kickoff(null);
    // Lets browser tests read the match. Dev server only.
    if (import.meta.env.DEV) Object.assign(window, { __soccer: { you, cpu, ball, score } });

    const towards = (b: Runner, p: Vec, slowRadius: number): Vec => {
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d < 4) return ZERO;
      const s = Math.min(1, d / slowRadius);
      return { x: (dx / d) * s, y: (dy / d) * s };
    };

    const steer = (b: Runner, want: Vec, speed: number, accel: number, dt: number) => {
      const k = Math.min(1, accel * dt);
      b.vx += (want.x * speed - b.vx) * k;
      b.vy += (want.y * speed - b.vy) * k;
      const p = clampToPitch({ x: b.x + b.vx * dt, y: b.y + b.vy * dt });
      if (p.x !== b.x + b.vx * dt) b.vx = 0;
      if (p.y !== b.y + b.vy * dt) b.vy = 0;
      b.x = p.x;
      b.y = p.y;
      if (Math.abs(b.vx) > 25) b.facing = b.vx > 0 ? 1 : -1;
      b.kickT = Math.max(0, b.kickT - dt);
    };

    const playerWant = (): Vec => {
      const kx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
      const ky = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
      if (kx || ky) {
        moveTarget = null;
        const d = Math.hypot(kx, ky);
        return { x: kx / d, y: ky / d };
      }
      if (!moveTarget) return ZERO;
      const want = towards(you, moveTarget, 30);
      if (!held && want === ZERO) moveTarget = null;
      return want;
    };

    const kick = (b: Runner, dx: number, dy: number, power: number) => {
      if (Math.hypot(ball.x - b.x, ball.y - b.y) > REACH || ball.z > 24) return false;
      const n = Math.hypot(dx, dy) || 1;
      ball.vx = (dx / n) * power + b.vx * 0.2;
      ball.vy = (dy / n) * power + b.vy * 0.2;
      // Kept low, so a pet or goalie in the way blocks it instead of it sailing over.
      ball.vz = 110;
      b.kickT = 0.22;
      return true;
    };

    const playerKick = (want: Vec) => {
      if (kickAt && Math.hypot(kickAt.x - ball.x, kickAt.y - ball.y) > 30) {
        return kick(you, kickAt.x - ball.x, kickAt.y - ball.y, KICK_SPEED);
      }
      let dx = want.x || want.y ? want.x : ball.x - you.x;
      let dy = want.x || want.y ? want.y : ball.y - you.y;
      const n = Math.hypot(dx, dy) || 1;
      dx /= n;
      dy /= n;
      // A little help: a kick that's roughly toward the goal bends toward its far side.
      const far = ball.y > CY + 8 ? -1 : ball.y < CY - 8 ? 1 : dy >= 0 ? 1 : -1;
      const gx = PR + GOAL_DEPTH / 2 - ball.x;
      const gy = CY + far * GOAL_HALF * 0.55 - ball.y;
      const gn = Math.hypot(gx, gy) || 1;
      if ((dx * gx + dy * gy) / gn > 0.35) {
        dx = dx * 0.72 + (gx / gn) * 0.28;
        dy = dy * 0.72 + (gy / gn) * 0.28;
      }
      return kick(you, dx, dy, KICK_SPEED);
    };

    // The computer attacks the left goal. It gets behind the ball, dribbles toward the goal,
    // and shoots when it's close enough (or when you're about to steal the ball).
    const cpuThink = (dt: number, lead: number): Vec => {
      cpuCooldown -= dt;
      cpuWait -= dt;
      if (cpuWait > 0) return ZERO;
      let gx = PL - GOAL_DEPTH / 2 - ball.x;
      let gy = CY + cpuAim - ball.y;
      const gn = Math.hypot(gx, gy) || 1;
      gx /= gn;
      gy /= gn;
      const bx = ball.x - cpu.x;
      const by = ball.y - cpu.y;
      const bd = Math.hypot(bx, by) || 1;
      const gap = PET_R + BALL_R;
      let target: Vec;
      if ((bx * gx + by * gy) / bd > 0.7 && bd < REACH + 8) {
        const youNear = Math.hypot(you.x - ball.x, you.y - ball.y) < 70;
        if (cpuCooldown <= 0) {
          const shoot = gn < CPU_SHOOT_RANGE || youNear;
          const wobble = (Math.random() - 0.5) * (shoot ? 0.42 - lead * 0.06 : 0.3);
          const c = Math.cos(wobble);
          const s = Math.sin(wobble);
          const power = shoot ? KICK_SPEED * (0.72 + Math.random() * 0.18) : CPU_TAP_SPEED;
          if (kick(cpu, gx * c - gy * s, gx * s + gy * c, power)) {
            cpuCooldown = shoot ? 0.7 : 0.35;
            // Next time, aim for one of the corners.
            if (shoot) cpuAim = (Math.random() < 0.5 ? -1 : 1) * GOAL_HALF * (0.4 + Math.random() * 0.3);
          }
        }
        target = { x: ball.x + gx * 40, y: ball.y + gy * 40 };
      } else if (cpu.x < ball.x + 4) {
        // On the wrong side of the ball: go round it instead of pushing it toward its own goal.
        let side = cpu.y < ball.y ? -1 : 1;
        const sy = ball.y + side * (gap + 30);
        if (sy < PT + 10 || sy > PB - 10) side = -side;
        target = { x: ball.x + gap + 24, y: ball.y + side * (gap + 30) };
      } else {
        target = { x: ball.x - gx * (gap + 4), y: ball.y - gy * (gap + 4) };
      }
      return towards(cpu, target, 24);
    };

    /** Running into the ball nudges it along (dribbling). Goalies are bouncier, to parry shots. */
    const bump = (b: Runner, r = PET_R, bounce = 1.4) => {
      if (ball.z > 18) return;
      const dx = ball.x - b.x;
      const dy = ball.y - b.y;
      const d = Math.hypot(dx, dy);
      const min = r + BALL_R;
      if (d >= min) return;
      const nx = d > 0.01 ? dx / d : b.facing;
      const ny = d > 0.01 ? dy / d : 0;
      ball.x = b.x + nx * min;
      ball.y = b.y + ny * min;
      const rel = (ball.vx - b.vx) * nx + (ball.vy - b.vy) * ny;
      if (rel < 0) {
        ball.vx -= nx * rel * bounce;
        ball.vy -= ny * rel * bounce;
      }
    };

    /** If the boards pushed the ball back into a pet, move the pet instead. */
    const unpin = (b: Runner) => {
      if (ball.z > 18) return;
      const dx = b.x - ball.x;
      const dy = b.y - ball.y;
      const d = Math.hypot(dx, dy);
      const min = PET_R + BALL_R;
      if (d >= min || d < 0.01) return;
      const p = clampToPitch({ x: ball.x + (dx / d) * min, y: ball.y + (dy / d) * min });
      b.x = p.x;
      b.y = p.y;
    };

    /** A goalie follows the ball along its line, and jumps to where a shot is heading. */
    const moveKeeper = (k: Runner, lineX: number, speed: number, dt: number) => {
      let ty = CY + (ball.y - CY) * 0.7;
      if ((lineX - ball.x) * ball.vx > 0 && Math.abs(ball.vx) > 60) {
        const tt = (lineX - ball.x) / ball.vx;
        if (tt < 0.6) ty = ball.y + ball.vy * tt;
      }
      ty = clamp(ty, CY - GOAL_HALF + 8, CY + GOAL_HALF - 8);
      const dy = clamp(ty - k.y, -speed * dt, speed * dt);
      k.vy = dt > 0 ? dy / dt : 0;
      k.y += dy;
    };

    /** Pets can't walk through a goalie. */
    const shove = (b: Runner, k: Runner) => {
      const dx = b.x - k.x;
      const dy = b.y - k.y;
      const d = Math.hypot(dx, dy);
      const min = PET_R + KEEPER_R - 6;
      if (d >= min) return;
      const nx = d > 0.01 ? dx / d : k.facing;
      const ny = d > 0.01 ? dy / d : 0;
      Object.assign(b, clampToPitch({ x: k.x + nx * min, y: k.y + ny * min }));
    };

    const separatePets = () => {
      const dx = cpu.x - you.x;
      const dy = cpu.y - you.y;
      const d = Math.hypot(dx, dy);
      const min = PET_R * 1.8;
      if (d >= min || d < 0.01) return;
      const push = (min - d) / 2;
      Object.assign(you, clampToPitch({ x: you.x - (dx / d) * push, y: you.y - (dy / d) * push }));
      Object.assign(cpu, clampToPitch({ x: cpu.x + (dx / d) * push, y: cpu.y + (dy / d) * push }));
    };

    const stepBall = (h: number) => {
      bump(you);
      bump(cpu);
      bump(yourKeeper, KEEPER_R, 1.7);
      bump(cpuKeeper, KEEPER_R, 1.7);
      ball.x += ball.vx * h;
      ball.y += ball.vy * h;
      if (ball.z > 0 || ball.vz > 0) {
        ball.vz -= GRAVITY * h;
        ball.z += ball.vz * h;
        if (ball.z <= 0) {
          ball.z = 0;
          ball.vz = ball.vz < -90 ? -ball.vz * 0.45 : 0;
        }
      }
      const inNet = ball.x < PL || ball.x > PR;
      const f = Math.exp(-(inNet ? 5 : ball.z > 0 ? 0.35 : BALL_FRICTION) * h);
      ball.vx *= f;
      ball.vy *= f;

      if (inNet) {
        // The side and back nets catch it.
        const top = CY - GOAL_HALF + BALL_R;
        const bottom = CY + GOAL_HALF - BALL_R;
        if (ball.y < top) {
          ball.y = top;
          ball.vy = Math.abs(ball.vy) * 0.3;
        } else if (ball.y > bottom) {
          ball.y = bottom;
          ball.vy = -Math.abs(ball.vy) * 0.3;
        }
        if (ball.x < PL - GOAL_DEPTH + BALL_R) {
          ball.x = PL - GOAL_DEPTH + BALL_R;
          ball.vx = Math.abs(ball.vx) * 0.2;
        } else if (ball.x > PR + GOAL_DEPTH - BALL_R) {
          ball.x = PR + GOAL_DEPTH - BALL_R;
          ball.vx = -Math.abs(ball.vx) * 0.2;
        }
      } else {
        if (ball.y < PT + BALL_R) {
          ball.y = PT + BALL_R;
          ball.vy = Math.abs(ball.vy) * BOUNCE;
        } else if (ball.y > PB - BALL_R) {
          ball.y = PB - BALL_R;
          ball.vy = -Math.abs(ball.vy) * BOUNCE;
        }
        const offMouth = Math.abs(ball.y - CY) >= GOAL_HALF;
        if (offMouth && ball.x < PL + BALL_R) {
          ball.x = PL + BALL_R;
          ball.vx = Math.abs(ball.vx) * BOUNCE;
        } else if (offMouth && ball.x > PR - BALL_R) {
          ball.x = PR - BALL_R;
          ball.vx = -Math.abs(ball.vx) * BOUNCE;
        }
        // The pitch tilts gently away from the boards, so the ball never gets stuck against them.
        const edge = 26;
        const push = 260 * h;
        if (ball.y < PT + edge) ball.vy += push;
        else if (ball.y > PB - edge) ball.vy -= push;
        if (Math.abs(ball.y - CY) > GOAL_HALF + BALL_R) {
          if (ball.x < PL + edge) ball.vx += push;
          else if (ball.x > PR - edge) ball.vx -= push;
        }
      }

      for (const px of [PL, PR]) {
        for (const py of [CY - GOAL_HALF, CY + GOAL_HALF]) {
          const dx = ball.x - px;
          const dy = ball.y - py;
          const d = Math.hypot(dx, dy);
          const min = POST_R + BALL_R;
          if (d >= min || d < 0.001) continue;
          const nx = dx / d;
          const ny = dy / d;
          ball.x = px + nx * min;
          ball.y = py + ny * min;
          const vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            ball.vx -= (1 + BOUNCE) * vn * nx;
            ball.vy -= (1 + BOUNCE) * vn * ny;
          }
        }
      }
      ball.spin += (ball.vx * h) / BALL_R;
    };

    const goal = (side: Side) => {
      score[side]++;
      lastScorer = side;
      phase = 'goal';
      pause = GOAL_PAUSE;
      moveTarget = null;
      kickBuffer = 0;
    };

    const look = (b: Runner) => ({ ...b, moving: Math.hypot(b.vx, b.vy) > 30, kicking: b.kickT > 0 });

    const draw = () => {
      ctx.drawImage(pitch, 0, 0, W, H);
      const cheering = phase === 'goal' ? lastScorer : null;
      let youBob = 0;
      const things = [
        { y: you.y, draw: () => (youBob = drawRunner(ctx, look(you), youImg, SUN, cheering === 'you', t)) },
        { y: cpu.y, draw: () => drawRunner(ctx, look(cpu), cpuImg, BERRY, cheering === 'cpu', t) },
        { y: yourKeeper.y, draw: () => drawRunner(ctx, look(yourKeeper), youImg, SUN, cheering === 'you', t, 0.8) },
        { y: cpuKeeper.y, draw: () => drawRunner(ctx, look(cpuKeeper), cpuImg, BERRY, cheering === 'cpu', t, 0.8) },
        { y: ball.y + 1, draw: () => drawBall(ctx, ball, ballImg) },
      ].sort((a, b) => a.y - b.y);
      for (const thing of things) thing.draw();

      drawYouArrow(ctx, you.x, you.y, youBob);

      if (phase === 'countdown') {
        banner(ctx, String(Math.max(1, Math.ceil(pause / (COUNTDOWN / 3)))), CY - 10, 96, SUN);
        banner(ctx, 'Score in the goal on the right!', CY + 56, 34, '#fff');
      } else if (phase === 'goal') {
        banner(ctx, lastScorer === 'you' ? 'GOAL!' : 'Computer scores!', CY, lastScorer === 'you' ? 96 : 64, lastScorer === 'you' ? SUN : BERRY);
      } else if (phase === 'over') {
        banner(ctx, 'Full time!', CY - 10, 84, SUN);
        banner(ctx, `${score.you} - ${score.cpu}`, CY + 56, 48, '#fff');
      } else if (goFlash > 0) {
        banner(ctx, 'Go!', CY - 10, 96, SUN);
      }
    };

    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      // Capped so a hidden tab (which stops animating) simply pauses the match.
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      if (phase === 'countdown' || phase === 'goal') {
        pause -= dt;
        if (pause <= 0) {
          if (phase === 'goal') kickoff(lastScorer === 'you' ? 'cpu' : 'you');
          phase = 'play';
          goFlash = 0.7;
        }
      } else if (phase === 'play') {
        clockLeft -= dt;
        if (clockLeft <= 0) {
          clockLeft = 0;
          phase = 'over';
          pause = FULL_TIME_PAUSE;
        }
      } else if (!ended) {
        pause -= dt;
        if (pause <= 0) {
          ended = true;
          onEndRef.current(score.you, score.cpu);
        }
      }
      goFlash = Math.max(0, goFlash - dt);

      const live = phase === 'play';
      const lead = clamp(score.you - score.cpu, -2, 3);
      const want = live ? playerWant() : ZERO;
      steer(you, want, PLAYER_SPEED, 12, dt);
      steer(cpu, live ? cpuThink(dt, lead) : ZERO, CPU_SPEED * (1 + 0.07 * lead), 7, dt);
      separatePets();
      // Goalies get quicker for the side that's behind.
      moveKeeper(yourKeeper, PL, KEEPER_SPEED * (1 - 0.08 * lead), dt);
      moveKeeper(cpuKeeper, PR, KEEPER_SPEED * (1 + 0.08 * lead), dt);
      for (const b of [you, cpu]) for (const k of [yourKeeper, cpuKeeper]) shove(b, k);

      if (kickBuffer > 0) {
        if (live && playerKick(want)) kickBuffer = 0;
        else kickBuffer -= dt;
        if (kickBuffer <= 0) kickAt = null;
      }

      // Small steps so a fast ball can't skip through a post or a pet.
      const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 6));
      for (let i = 0; i < steps; i++) stepBall(dt / steps);
      unpin(you);
      unpin(cpu);

      if (live && ball.x < PL - BALL_R) goal('cpu');
      else if (live && ball.x > PR + BALL_R) goal('you');

      const seconds = Math.ceil(clockLeft);
      if (seconds !== shown.seconds || score.you !== shown.you || score.cpu !== shown.cpu) {
        shown = { you: score.you, cpu: score.cpu, seconds };
        setHud(shown);
      }
      draw();
    };

    const toField = (e: PointerEvent): Vec => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      held = true;
      downAt = performance.now();
      downPos = toField(e);
      moveTarget = clampToPitch(downPos);
    };
    const onMove = (e: PointerEvent) => {
      if (held) moveTarget = clampToPitch(toField(e));
    };
    const onUp = (e: PointerEvent) => {
      if (!held) return;
      held = false;
      const p = toField(e);
      const tap = performance.now() - downAt < 250 && Math.hypot(p.x - downPos.x, p.y - downPos.y) < 30;
      if (tap && Math.hypot(ball.x - you.x, ball.y - you.y) < REACH + 30) {
        kickAt = p;
        kickBuffer = 0.2;
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          kickAt = null;
          kickBuffer = 0.2;
        }
      } else if (MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        keys.add(e.code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => {
      keys.clear();
      held = false;
    };
    kickRef.current = () => {
      kickAt = null;
      kickBuffer = 0.2;
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [ready, seed, matchSeconds]);

  const clock = `${Math.floor(hud.seconds / 60)}:${String(hud.seconds % 60).padStart(2, '0')}`;
  return (
    <div className="arcade soccer">
      <div className="arcade__hud">
        <span className="hud-pill hud-pill--sun soccer__team">
          {pet?.name ?? 'You'} <strong>{hud.you}</strong>
        </span>
        <span className="hud-pill soccer__clock">{clock}</span>
        <span className="hud-pill hud-pill--berry soccer__team">
          Computer <strong>{hud.cpu}</strong>
        </span>
      </div>
      <div className="arcade__stage arcade__stage--pitch">
        <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--pitch" />
      </div>
      <button
        type="button"
        className="btn btn--sun btn--big soccer__kick"
        onPointerDown={(e) => {
          e.preventDefault();
          kickRef.current();
        }}
      >
        Kick!
      </button>
      <p className="muted soccer__tip">
        Arrow keys or WASD to run, Space to kick. On a touch screen, hold where you want to run and tap Kick, or tap near the
        ball to kick it that way.
      </p>
    </div>
  );
}
