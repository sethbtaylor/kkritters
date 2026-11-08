// Turns a pet's recolorable SVG into a plain image for drawing on a <canvas> (minigames).
import { loadSvgText } from './InlineSvg.tsx';
import { assetUrl, type SpriteManifest } from './manifest.ts';

export async function loadPetImage(
  manifest: SpriteManifest,
  speciesId: string,
  color: { hex: string; shade: string },
): Promise<HTMLImageElement | null> {
  const art = manifest.species[speciesId];
  if (!art) return null;
  let url: string;
  if (art.colorMode === 'variants') {
    url = assetUrl(art.src);
  } else {
    const text = await loadSvgText(assetUrl(art.src));
    if (!text) return null;
    const colored = text
      .replace(/var\(--pet-main[^)]*\)/g, color.hex)
      .replace(/var\(--pet-shade[^)]*\)/g, color.shade);
    // A data: URL, not a blob: URL: the production Content-Security-Policy only allows 'self' and data: images.
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colored)}`;
  }
  return loadImage(url);
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
