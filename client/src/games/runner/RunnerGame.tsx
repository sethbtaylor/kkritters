// Garden Dash: your pet runs through the garden. Jump (double-jump allowed) over obstacles,
// grab coins. Score = distance / 40 + 10 per coin.
import { useEffect, useRef, useState } from 'react';
import type { PetDTO } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { assetUrl, useManifest } from '../../art/manifest.ts';
import { loadImage, loadPetImage } from '../../art/petImage.ts';

const W = 800;
const H = 320;
const GROUND = 270;
const PET_X = 110;
const PET_SIZE = 76;
const GRAVITY = 2600; // px/s^2
const JUMP = -900;
const DOUBLE_JUMP = -780;
const START_SPEED = 330;
const MAX_SPEED = 800;
const ACCEL = 9; // px/s per second

const OBSTACLE_SIZES = [
  { w: 74, h: 46 },
  { w: 66, h: 46 },
  { w: 74, h: 56 },
];

interface Props {
  pet: PetDTO | undefined;
  onEnd: (score: number) => void;
}

export function RunnerGame({ pet, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const [hud, setHud] = useState({ score: 0, coins: 0, started: false, over: false });
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !manifest || !catalog) return;
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    const art = manifest.games.runner;
    let petImg: HTMLImageElement | null = null;
    const obstacleImgs: (HTMLImageElement | null)[] = [];
    let coinImg: HTMLImageElement | null = null;
    const color = (pet && catalog.color(pet.colorId)) ?? catalog.colors[0]!;
    void loadPetImage(manifest, pet?.speciesId ?? catalog.species[0]!.id, color).then((img) => (petImg = img));
    if (art) {
      void Promise.all(art.obstacles.map((p) => loadImage(assetUrl(p)))).then((imgs) => obstacleImgs.push(...imgs));
      void loadImage(assetUrl(art.coin)).then((img) => (coinImg = img));
    }

    let started = false;
    let over = false;
    let y = GROUND - PET_SIZE;
    let vy = 0;
    let jumpsLeft = 2;
    let speed = START_SPEED;
    let distance = 0;
    let coins = 0;
    let nextObstacleIn = 500;
    let nextCoinIn = 700;
    let t = 0;
    const obstacles: { x: number; kind: number }[] = [];
    const pickups: { x: number; y: number; taken: boolean; t: number }[] = [];
    const sparkles: { x: number; y: number; life: number }[] = [];
    let last = performance.now();
    let raf = 0;
    let lastScore = -1;

    const score = () => Math.floor(distance / 40) + coins * 10;

    const jump = () => {
      if (over) return;
      if (!started) {
        started = true;
        setHud((h) => ({ ...h, started: true }));
      }
      if (jumpsLeft > 0) {
        vy = jumpsLeft === 2 ? JUMP : DOUBLE_JUMP;
        jumpsLeft--;
      }
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      if (started && !over) {
        speed = Math.min(MAX_SPEED, speed + ACCEL * dt);
        const dx = speed * dt;
        distance += dx;

        vy += GRAVITY * dt;
        y += vy * dt;
        if (y >= GROUND - PET_SIZE) {
          y = GROUND - PET_SIZE;
          vy = 0;
          jumpsLeft = 2;
        }

        nextObstacleIn -= dx;
        if (nextObstacleIn <= 0) {
          obstacles.push({ x: W + 20, kind: Math.floor(Math.random() * OBSTACLE_SIZES.length) });
          // Gaps grow with speed so the game stays fair as it gets faster.
          nextObstacleIn = 260 + Math.random() * 320 + speed * 0.45;
        }
        nextCoinIn -= dx;
        if (nextCoinIn <= 0) {
          const height = GROUND - 70 - Math.random() * 110;
          const count = 1 + Math.floor(Math.random() * 3);
          for (let i = 0; i < count; i++) pickups.push({ x: W + 20 + i * 44, y: height, taken: false, t: Math.random() * 6 });
          nextCoinIn = 500 + Math.random() * 600;
        }

        for (const o of obstacles) o.x -= dx;
        for (const p of pickups) p.x -= dx;
        while (obstacles.length && obstacles[0]!.x < -100) obstacles.shift();
        while (pickups.length && pickups[0]!.x < -50) pickups.shift();

        // Collisions with a forgiving hitbox.
        const inset = PET_SIZE * 0.22;
        const px1 = PET_X + inset;
        const px2 = PET_X + PET_SIZE - inset;
        const py1 = y + inset;
        const py2 = y + PET_SIZE - 6;
        for (const o of obstacles) {
          const size = OBSTACLE_SIZES[o.kind]!;
          const ox1 = o.x + 10;
          const ox2 = o.x + size.w - 10;
          const oy1 = GROUND - size.h + 10;
          if (px2 > ox1 && px1 < ox2 && py2 > oy1) {
            over = true;
            setHud({ score: score(), coins, started: true, over: true });
            setTimeout(() => onEndRef.current(score()), 900);
          }
        }
        for (const p of pickups) {
          if (!p.taken && p.x + 30 > px1 && p.x < px2 && p.y + 30 > py1 && p.y < py2) {
            p.taken = true;
            coins++;
            sparkles.push({ x: p.x + 15, y: p.y + 15, life: 1 });
          }
        }
        const s = score();
        if (s !== lastScore) {
          lastScore = s;
          setHud({ score: s, coins, started: true, over: false });
        }
      }

      draw();
      raf = requestAnimationFrame(step);
    };

    const draw = () => {
      // Sky and sun
      const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
      sky.addColorStop(0, '#BDE8FF');
      sky.addColorStop(1, '#E8F8FF');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#FFF2A8';
      ctx.beginPath();
      ctx.arc(690, 60, 30, 0, Math.PI * 2);
      ctx.fill();

      // Clouds and two layers of hills, scrolling at different speeds.
      for (let i = 0; i < 4; i++) {
        const cx = (((i * 260 - distance * 0.08) % (W + 200)) + W + 200) % (W + 200) - 100;
        cloud(ctx, cx, 50 + (i % 2) * 40);
      }
      hills(ctx, distance * 0.2, GROUND - 40, 70, '#B4EBC4');
      hills(ctx, distance * 0.45, GROUND - 10, 50, '#8EDB9A');

      // Ground
      ctx.fillStyle = '#7BCB6B';
      ctx.fillRect(0, GROUND, W, H - GROUND);
      ctx.fillStyle = '#6BBA5C';
      for (let x = -(distance % 40); x < W; x += 40) ctx.fillRect(x, GROUND + 14, 20, 6);
      ctx.strokeStyle = '#2a2350';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, GROUND);
      ctx.lineTo(W, GROUND);
      ctx.stroke();

      // Coins
      for (const p of pickups) {
        if (p.taken) continue;
        const bob = Math.sin(t * 5 + p.t) * 4;
        if (coinImg) ctx.drawImage(coinImg, p.x, p.y + bob, 30, 30);
        else {
          ctx.fillStyle = '#FFD23F';
          ctx.beginPath();
          ctx.arc(p.x + 15, p.y + 15 + bob, 13, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Obstacles
      for (const o of obstacles) {
        const size = OBSTACLE_SIZES[o.kind]!;
        const img = obstacleImgs[o.kind];
        if (img) ctx.drawImage(img, o.x, GROUND - size.h + 4, size.w, size.h);
        else {
          ctx.fillStyle = '#B07A55';
          ctx.fillRect(o.x, GROUND - size.h, size.w, size.h);
        }
      }

      // Pet: bobs while running, tilts in the air.
      ctx.save();
      const onGround = y >= GROUND - PET_SIZE - 0.5;
      const bob = started && !over && onGround ? Math.abs(Math.sin(t * 14)) * -5 : 0;
      ctx.translate(PET_X + PET_SIZE / 2, y + PET_SIZE / 2 + bob);
      if (!onGround) ctx.rotate(Math.max(-0.25, Math.min(0.25, vy / 3000)));
      if (over) ctx.rotate(-0.4);
      if (petImg) ctx.drawImage(petImg, -PET_SIZE / 2, -PET_SIZE / 2, PET_SIZE, PET_SIZE);
      ctx.restore();

      for (const s of sparkles) {
        s.life -= 0.04;
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = '#FFD23F';
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const r = (1 - s.life) * 26;
          ctx.beginPath();
          ctx.arc(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      while (sparkles.length && sparkles[0]!.life <= 0) sparkles.shift();

      if (over) {
        ctx.font = '700 48px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#2a2350';
        ctx.strokeText('Bonk!', W / 2, 130);
        ctx.fillStyle = '#FF8C42';
        ctx.fillText('Bonk!', W / 2, 130);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        jump();
      }
    };
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      jump();
    };
    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onPointer);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onPointer);
    };
  }, [manifest, catalog, pet]);

  return (
    <div className="arcade">
      <div className="arcade__hud">
        <span className="hud-pill">Score {hud.score.toLocaleString()}</span>
        <span className="hud-pill hud-pill--sun">Coins {hud.coins}</span>
      </div>
      <div className="arcade__stage">
        <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--wide" />
        {!hud.started && <div className="arcade__overlay">Tap or press Space to jump!<br /><small>Tap again in the air to double-jump.</small></div>}
      </div>
    </div>
  );
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.arc(x + 22, y - 10, 22, 0, Math.PI * 2);
  ctx.arc(x + 48, y, 18, 0, Math.PI * 2);
  ctx.rect(x, y, 48, 18);
  ctx.fill();
}

function hills(ctx: CanvasRenderingContext2D, offset: number, base: number, height: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, GROUND);
  for (let x = 0; x <= W; x += 10) {
    const u = (x + offset) / 160;
    ctx.lineTo(x, base - (Math.sin(u) * 0.5 + 0.5) * height * (0.6 + 0.4 * Math.sin(u * 0.37)));
  }
  ctx.lineTo(W, GROUND);
  ctx.closePath();
  ctx.fill();
}
