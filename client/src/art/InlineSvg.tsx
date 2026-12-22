import { useEffect, useMemo, useState, type CSSProperties } from 'react';

// SVGs are inlined (rather than <img>) so CSS variables like --pet-main can recolor them and
// CSS can animate their parts (blinking eyes, a swimming goldfish...). Only ever used with our
// own files from /assets.
const cache = new Map<string, Promise<string>>();
let instances = 0;

export function loadSvgText(url: string) {
  let pending = cache.get(url);
  if (!pending) {
    pending = fetch(url).then((r) => (r.ok ? r.text() : ''));
    cache.set(url, pending);
  }
  return pending;
}

/**
 * Gives every id in the SVG a per-instance prefix. Without this, two pets on one page would
 * share gradient ids and one pet's colors would leak into the other.
 */
function scopeIds(markup: string, prefix: string) {
  return markup
    .replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`);
}

interface Props {
  src: string;
  className?: string;
  style?: CSSProperties;
  /** e.g. "xMidYMax meet" to sit on the bottom edge, "none" to stretch. */
  preserveAspectRatio?: string;
  /** Changes the SVG text before it's shown (e.g. dressing a pet). Keep it stable: it reruns when it changes. */
  transform?: (text: string) => string;
}

export function InlineSvg({ src, className, style, preserveAspectRatio, transform }: Props) {
  const [markup, setMarkup] = useState('');
  const prefix = useMemo(() => `s${++instances}-`, []);
  useEffect(() => {
    let live = true;
    loadSvgText(src).then(
      (text) => {
        if (!live) return;
        let scoped = scopeIds(transform ? transform(text) : text, prefix);
        if (preserveAspectRatio) scoped = scoped.replace('<svg ', `<svg preserveAspectRatio="${preserveAspectRatio}" `);
        setMarkup(scoped);
      },
      () => live && setMarkup(''),
    );
    return () => {
      live = false;
    };
  }, [src, prefix, preserveAspectRatio, transform]);
  return <span className={className} style={style} aria-hidden dangerouslySetInnerHTML={{ __html: markup }} />;
}
