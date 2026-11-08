// Treat Match: swap neighbouring treats to make lines of 3+. Timed round, chains multiply points.
import { useEffect, useRef, useState } from 'react';
import { assetUrl, useManifest } from '../../art/manifest.ts';
import { loadImage } from '../../art/petImage.ts';
import { adjacent, collapse, createGrid, findMatches, hasMoves, mulberry32, pointsFor, swap, type Cell, type Grid, type Tile } from './logic.ts';

const SIZE = 7;
const S = 64; // logical cell size
const BOARD = SIZE * S;
const COLORS = ['#FFF1D6', '#D9F1FF', '#FFE2C2', '#F3E2CF', '#FFD9E0', '#FFF4BF'];

interface Sprite {
  x: number;
  y: number;
  scale: number;
  dying: boolean;
}

interface Props {
  seed: number;
  seconds: number;
  onEnd: (score: number) => void;
}

export function MatchGame({ seed, seconds, onEnd }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const [hud, setHud] = useState({ score: 0, timeLeft: seconds, chain: 0 });
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !manifest) return;
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = BOARD * dpr;
    canvas.height = BOARD * dpr;
    ctx.scale(dpr, dpr);

    const tilePaths = manifest.games.match3?.tiles ?? [];
    const kinds = Math.max(4, Math.min(6, tilePaths.length || 6));
    const images: (HTMLImageElement | null)[] = [];
    void Promise.all(tilePaths.slice(0, kinds).map((p) => loadImage(assetUrl(p)))).then((imgs) => images.push(...imgs));

    const rand = mulberry32(seed);
    const grid: Grid = createGrid(SIZE, kinds, rand);
    const sprites = new Map<number, Sprite>();
    grid.forEach((row, r) => row.forEach((t, c) => t && sprites.set(t.id, { x: c * S, y: r * S, scale: 1, dying: false })));

    type Phase = 'idle' | 'swap' | 'unswap' | 'clear' | 'fall' | 'over';
    let phase: Phase = 'idle';
    let pending: [Cell, Cell] | null = null;
    let selected: Cell | null = null;
    let score = 0;
    let chain = 0;
    let dying: Tile[] = [];
    const floaters: { x: number; y: number; text: string; life: number }[] = [];
    const endsAt = performance.now() + seconds * 1000;
    let finished = false;
    let raf = 0;

    const settle = () => {
      let still = true;
      grid.forEach((row, r) =>
        row.forEach((t, c) => {
          if (!t) return;
          const s = sprites.get(t.id)!;
          const tx = c * S;
          const ty = r * S;
          s.x += (tx - s.x) * 0.35;
          const dy = ty - s.y;
          s.y += Math.sign(dy) * Math.min(Math.abs(dy), Math.max(4, Math.abs(dy) * 0.25));
          if (Math.abs(tx - s.x) < 0.5) s.x = tx;
          if (Math.abs(ty - s.y) < 0.5) s.y = ty;
          if (s.x !== tx || s.y !== ty) still = false;
        }),
      );
      return still;
    };

    const startClear = () => {
      const matches = findMatches(grid);
      if (!matches.length) return false;
      chain++;
      const gained = pointsFor(matches.length, chain);
      score += gained;
      const mid = matches[Math.floor(matches.length / 2)]!;
      floaters.push({ x: mid.c * S + S / 2, y: mid.r * S + S / 2, text: chain > 1 ? `+${gained} x${chain}` : `+${gained}`, life: 1 });
      dying = matches.map(({ r, c }) => grid[r]![c]!).filter(Boolean);
      for (const t of dying) sprites.get(t.id)!.dying = true;
      for (const { r, c } of matches) grid[r]![c] = null;
      phase = 'clear';
      setHud({ score, timeLeft: Math.max(0, Math.ceil((endsAt - performance.now()) / 1000)), chain });
      return true;
    };

    const step = () => {
      const now = performance.now();
      const timeLeft = Math.max(0, (endsAt - now) / 1000);

      if (phase === 'swap' || phase === 'unswap') {
        if (settle()) {
          if (phase === 'swap') {
            chain = 0;
            if (!startClear()) {
              swap(grid, pending![0], pending![1]);
              phase = 'unswap';
            }
          } else phase = 'idle';
        }
      } else if (phase === 'clear') {
        let done = true;
        for (const t of dying) {
          const s = sprites.get(t.id)!;
          s.scale -= 0.12;
          if (s.scale > 0) done = false;
        }
        if (done) {
          dying.forEach((t) => sprites.delete(t.id));
          dying = [];
          for (const { tile, c, fromRow } of collapse(grid, kinds, rand)) {
            sprites.set(tile.id, { x: c * S, y: fromRow * S, scale: 1, dying: false });
          }
          phase = 'fall';
        }
      } else if (phase === 'fall') {
        if (settle() && !startClear()) {
          if (!hasMoves(grid)) {
            // Out of moves: gently reshuffle into a fresh board.
            const fresh = createGrid(SIZE, kinds, rand);
            fresh.forEach((row, r) => row.forEach((t, c) => (grid[r]![c] = t)));
            sprites.clear();
            grid.forEach((row, r) => row.forEach((t, c) => t && sprites.set(t.id, { x: c * S, y: r * S - BOARD, scale: 1, dying: false })));
            phase = 'fall';
          } else phase = 'idle';
        }
      } else {
        settle();
      }

      if (timeLeft <= 0 && phase === 'idle' && !finished) {
        finished = true;
        phase = 'over';
        setHud({ score, timeLeft: 0, chain });
        setTimeout(() => onEndRef.current(score), 600);
      }

      draw(timeLeft);
      raf = requestAnimationFrame(step);
    };

    let lastHud = -1;
    const draw = (timeLeft: number) => {
      const secs = Math.ceil(timeLeft);
      if (secs !== lastHud) {
        lastHud = secs;
        setHud((h) => ({ ...h, timeLeft: secs }));
      }
      ctx.clearRect(0, 0, BOARD, BOARD);
      ctx.fillStyle = '#FFF8EC';
      ctx.fillRect(0, 0, BOARD, BOARD);
      for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
          if ((r + c) % 2) {
            ctx.fillStyle = '#FCEFD9';
            ctx.fillRect(c * S, r * S, S, S);
          }
        }
      }
      const drawTile = (t: Tile) => {
        const s = sprites.get(t.id);
        if (!s || s.y < -S) return;
        const pad = 5;
        const size = (S - pad * 2) * Math.max(0, s.scale);
        const cx = s.x + S / 2;
        const cy = s.y + S / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = COLORS[t.kind % COLORS.length]!;
        ctx.strokeStyle = '#2a2350';
        ctx.lineWidth = 2.5;
        roundRect(ctx, -size / 2, -size / 2, size, size, 12 * s.scale);
        ctx.fill();
        ctx.stroke();
        const img = images[t.kind];
        if (img) ctx.drawImage(img, -size * 0.42, -size * 0.42, size * 0.84, size * 0.84);
        ctx.restore();
      };
      grid.forEach((row) => row.forEach((t) => t && drawTile(t)));
      dying.forEach(drawTile);
      if (selected) {
        ctx.strokeStyle = '#F15BB5';
        ctx.lineWidth = 4;
        roundRect(ctx, selected.c * S + 2, selected.r * S + 2, S - 4, S - 4, 14);
        ctx.stroke();
      }
      for (const f of floaters) {
        f.life -= 0.02;
        f.y -= 0.8;
        ctx.globalAlpha = Math.max(0, f.life);
        ctx.font = '700 22px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#2a2350';
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = '#FFD23F';
        ctx.fillText(f.text, f.x, f.y);
        ctx.globalAlpha = 1;
      }
      while (floaters.length && floaters[0]!.life <= 0) floaters.shift();
    };

    // ---- input ----
    let down: { cell: Cell; x: number; y: number } | null = null;
    const cellFrom = (e: PointerEvent): Cell | null => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * BOARD;
      const y = ((e.clientY - rect.top) / rect.height) * BOARD;
      const c = Math.floor(x / S);
      const r = Math.floor(y / S);
      return r >= 0 && r < SIZE && c >= 0 && c < SIZE ? { r, c } : null;
    };
    const trySwap = (a: Cell, b: Cell) => {
      if (phase !== 'idle' || performance.now() >= endsAt) return;
      if (b.r < 0 || b.r >= SIZE || b.c < 0 || b.c >= SIZE) return;
      selected = null;
      pending = [a, b];
      swap(grid, a, b);
      phase = 'swap';
    };
    const onDown = (e: PointerEvent) => {
      const cell = cellFrom(e);
      if (!cell) return;
      canvas.setPointerCapture(e.pointerId);
      down = { cell, x: e.clientX, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const rect = canvas.getBoundingClientRect();
      const threshold = (rect.width / SIZE) * 0.35;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return;
      const dir = Math.abs(dx) > Math.abs(dy) ? { r: 0, c: Math.sign(dx) } : { r: Math.sign(dy), c: 0 };
      trySwap(down.cell, { r: down.cell.r + dir.r, c: down.cell.c + dir.c });
      down = null;
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const cell = cellFrom(e) ?? down.cell;
      if (selected && adjacent(selected, cell)) trySwap(selected, cell);
      else selected = selected && selected.r === cell.r && selected.c === cell.c ? null : cell;
      down = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
    };
  }, [seed, seconds, manifest]);

  return (
    <div className="arcade">
      <div className="arcade__hud">
        <span className="hud-pill">Score {hud.score.toLocaleString()}</span>
        {hud.chain > 1 && <span className="hud-pill hud-pill--berry">Combo x{hud.chain}</span>}
        <span className={`hud-pill ${hud.timeLeft <= 10 ? 'hud-pill--hurry' : ''}`}>{hud.timeLeft}s</span>
      </div>
      <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--square" />
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
