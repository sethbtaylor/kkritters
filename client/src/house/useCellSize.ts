import { useEffect, useRef, useState } from 'react';
import { SIDE_RATIO } from './RoomView.tsx';

/**
 * Grid cell size (px) that fits a room's width (plus its angled side walls) inside the
 * element `ref` is attached to, while leaving room on screen for controls below.
 */
export function useCellSize(cols: number, rows: number, heightShare = 0.56) {
  const ref = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(56);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const byWidth = el.clientWidth / (cols + SIDE_RATIO * 2);
      const byHeight = (window.innerHeight * heightShare) / rows;
      setCell(Math.max(26, Math.min(72, Math.floor(Math.min(byWidth, byHeight)))));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [cols, rows, heightShare]);
  return { ref, cell };
}
