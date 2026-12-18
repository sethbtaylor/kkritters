// Small shared pieces for the canvas arcade games (Wave Rider, Snowy Slopes): loading the pet
// and coin pictures, sparkles, floating "+50" labels, and a sharp canvas on any screen.
import type { PetDTO } from '@kk/shared';
import type { CatalogLookup } from '../api/hooks.ts';
import { assetUrl, type SpriteManifest } from '../art/manifest.ts';
import { loadImage, loadPetImage } from '../art/petImage.ts';

export const INK = '#2a2350';

/** Sizes the canvas backing store for the screen's pixel density; draw in W x H units after this. */
export function setupCanvas(canvas: HTMLCanvasElement, w: number, h: number) {
  const ctx = canvas.getContext('2d')!;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  return ctx;
}

/** The player's pet and the arcade coin. Both arrive a moment later; draw nothing until then. */
export function loadGameArt(manifest: SpriteManifest, catalog: CatalogLookup, pet: PetDTO | undefined) {
  const art = { pet: null as HTMLImageElement | null, coin: null as HTMLImageElement | null };
  const color = (pet && catalog.color(pet.colorId)) ?? catalog.colors[0]!;
  void loadPetImage(manifest, pet?.speciesId ?? catalog.species[0]!.id, color).then((img) => (art.pet = img));
  const coin = manifest.games.runner?.coin;
  if (coin) void loadImage(assetUrl(coin)).then((img) => (art.coin = img));
  return art;
}

export function drawCoin(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, size = 30) {
  if (img) ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
  else {
    ctx.fillStyle = '#FFD23F';
    ctx.beginPath();
    ctx.arc(x, y, size * 0.43, 0, Math.PI * 2);
    ctx.fill();
  }
}

interface Burst {
  x: number;
  y: number;
  life: number;
  color: string;
}
interface Label {
  x: number;
  y: number;
  life: number;
  text: string;
  color: string;
}

/** Sparkle bursts and floating labels ("+50 Spin!"). Call draw() once per frame. */
export function makeEffects() {
  const bursts: Burst[] = [];
  const labels: Label[] = [];
  return {
    burst(x: number, y: number, color = '#FFD23F') {
      bursts.push({ x, y, life: 1, color });
    },
    label(x: number, y: number, text: string, color = '#FF8C42') {
      labels.push({ x, y, life: 1, text, color });
    },
    draw(ctx: CanvasRenderingContext2D, dt: number) {
      for (const b of bursts) {
        b.life -= dt * 2.4;
        ctx.globalAlpha = Math.max(0, b.life);
        ctx.fillStyle = b.color;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const r = (1 - b.life) * 28;
          ctx.beginPath();
          ctx.arc(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.font = '700 22px Fredoka, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      for (const l of labels) {
        l.life -= dt * 1.1;
        l.y -= dt * 40;
        ctx.globalAlpha = Math.max(0, Math.min(1, l.life * 2));
        ctx.strokeText(l.text, l.x, l.y);
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, l.x, l.y);
      }
      ctx.globalAlpha = 1;
      for (let i = bursts.length - 1; i >= 0; i--) if (bursts[i]!.life <= 0) bursts.splice(i, 1);
      for (let i = labels.length - 1; i >= 0; i--) if (labels[i]!.life <= 0) labels.splice(i, 1);
    },
  };
}

/** Big outlined words in the middle of the screen ("Wipeout!"). */
export function bigText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#FF8C42') {
  ctx.font = '700 48px Fredoka, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 8;
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** A rounded rectangle path (filled and/or stroked by the caller). */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Wraps an angle into -PI..PI. */
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

