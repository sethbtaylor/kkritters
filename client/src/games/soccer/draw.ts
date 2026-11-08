// Drawing for Pet Soccer, shared by the 1-player game and 2-player matches.
import { SOCCER } from '@kk/shared';

const { W, H, PL, PR, PT, PB, CX, CY, GOAL_HALF, GOAL_DEPTH, POST_R, BALL_R, PET_R, PET_SIZE } = SOCCER;

export const INK = '#2a2350';
export const SUN = '#FFD23F';
export const BERRY = '#F15BB5';
const TAU = Math.PI * 2;

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
}

/** Sizes the canvas for the screen and paints the pitch once into a second canvas to copy each frame. */
export function setupCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  const pitch = document.createElement('canvas');
  pitch.width = W * dpr;
  pitch.height = H * dpr;
  const pctx = pitch.getContext('2d')!;
  pctx.scale(dpr, dpr);
  paintPitch(pctx);
  return { ctx, pitch };
}

export interface RunnerLook {
  x: number;
  y: number;
  facing: number;
  moving: boolean;
  kicking: boolean;
}

/** A pet with its team ring and shadow. Returns how high it is bobbing, for things drawn above it. */
export function drawRunner(
  ctx: CanvasRenderingContext2D,
  b: RunnerLook,
  img: HTMLImageElement | null,
  ring: string,
  cheering: boolean,
  t: number,
  scale = 1,
) {
  const bob = cheering ? Math.abs(Math.sin(t * 9)) * 16 : b.kicking ? 8 : b.moving ? Math.abs(Math.sin(t * 16)) * 4 : 0;
  ctx.fillStyle = 'rgba(42, 35, 80, 0.2)';
  ellipse(ctx, b.x, b.y, (PET_R + 4) * scale, 9 * scale);
  ctx.fill();
  ctx.strokeStyle = ring;
  ctx.lineWidth = 4;
  ellipse(ctx, b.x, b.y, (PET_R + 7) * scale, 11 * scale);
  ctx.stroke();
  ctx.save();
  ctx.translate(b.x, b.y - bob);
  ctx.scale(b.facing < 0 ? -scale : scale, scale);
  if (img) {
    ctx.drawImage(img, -PET_SIZE / 2, -PET_SIZE + 6, PET_SIZE, PET_SIZE);
  } else {
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(0, -PET_SIZE / 2, PET_SIZE / 3, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  return bob;
}

export function drawBall(ctx: CanvasRenderingContext2D, ball: { x: number; y: number; z: number; spin: number }, img: HTMLImageElement | null) {
  const s = Math.max(0.4, 1 - ball.z / 160);
  ctx.fillStyle = 'rgba(42, 35, 80, 0.22)';
  ellipse(ctx, ball.x, ball.y, BALL_R * s, BALL_R * 0.45 * s);
  ctx.fill();
  ctx.save();
  ctx.translate(ball.x, ball.y - BALL_R - ball.z);
  ctx.rotate(ball.spin);
  if (img) {
    ctx.drawImage(img, -BALL_R, -BALL_R, BALL_R * 2, BALL_R * 2);
  } else {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** Big outlined text across the middle of the pitch. */
export function banner(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, fill: string) {
  ctx.font = `700 ${size}px Fredoka, sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(6, size / 7);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, CX, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, CX, y);
}

/** A little arrow over your pet so you can always find it. `y` is its feet; `bob` its hop. */
export function drawYouArrow(ctx: CanvasRenderingContext2D, x: number, y: number, bob: number) {
  const ay = y - PET_SIZE - 4 - bob;
  ctx.fillStyle = SUN;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 10, ay - 12);
  ctx.lineTo(x + 10, ay - 12);
  ctx.lineTo(x, ay);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/** The grass, lines, boards and goals: yours (left) in yellow, the other side's (right) in pink. */
function paintPitch(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#4FA85A';
  ctx.fillRect(0, 0, W, H);
  const stripes = 10;
  const sw = (PR - PL) / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#7ED36F' : '#71C863';
    ctx.fillRect(PL + i * sw, PT, sw + 0.5, PB - PT);
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 4;
  ctx.strokeRect(PL, PT, PR - PL, PB - PT);
  ctx.beginPath();
  ctx.moveTo(CX, PT);
  ctx.lineTo(CX, PB);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(CX, CY, 62, 0, TAU);
  ctx.stroke();
  const spot = (x: number) => {
    ctx.beginPath();
    ctx.arc(x, CY, 5, 0, TAU);
    ctx.fill();
  };
  spot(CX);
  for (const left of [true, false]) {
    ctx.strokeRect(left ? PL : PR - 120, CY - 130, 120, 260);
    ctx.strokeRect(left ? PL : PR - 44, CY - 92, 44, 184);
    spot(left ? PL + 88 : PR - 88);
  }

  // Boards all round, with gaps for the goals.
  const board = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#FF8C42';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
  };
  board(PL - 16, PT - 34, PR - PL + 32, 34);
  ctx.fillStyle = '#FFB070';
  ctx.fillRect(PL - 14, PT - 32, PR - PL + 28, 8);
  board(PL - 16, PB, PR - PL + 32, 14);
  for (const x of [PL - 16, PR]) {
    board(x, PT, 16, CY - GOAL_HALF - PT);
    board(x, CY + GOAL_HALF, 16, PB - CY - GOAL_HALF);
  }

  for (const left of [true, false]) {
    const x0 = left ? PL - GOAL_DEPTH : PR;
    ctx.fillStyle = left ? 'rgba(255, 210, 63, 0.45)' : 'rgba(241, 91, 181, 0.35)';
    ctx.fillRect(x0, CY - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, CY - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.5;
    for (let d = -GOAL_HALF * 2; d < GOAL_HALF * 2 + GOAL_DEPTH; d += 9) {
      ctx.beginPath();
      ctx.moveTo(x0 + d, CY - GOAL_HALF);
      ctx.lineTo(x0 + d + GOAL_HALF * 2, CY + GOAL_HALF);
      ctx.moveTo(x0 + d, CY + GOAL_HALF);
      ctx.lineTo(x0 + d + GOAL_HALF * 2, CY - GOAL_HALF);
      ctx.stroke();
    }
    ctx.restore();

    const line = left ? PL : PR;
    const back = left ? PL - GOAL_DEPTH : PR + GOAL_DEPTH;
    for (const [color, width] of [
      [INK, 9],
      ['#fff', 5],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(line, CY - GOAL_HALF);
      ctx.lineTo(back, CY - GOAL_HALF);
      ctx.lineTo(back, CY + GOAL_HALF);
      ctx.lineTo(line, CY + GOAL_HALF);
      ctx.stroke();
    }
    for (const py of [CY - GOAL_HALF, CY + GOAL_HALF]) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(line, py, POST_R + 1, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }
}
