import { useEffect, useRef, useState } from 'react';
import { SIDE_RATIO } from './RoomView.tsx';

/**
 * Grid cell size (px) that fits a room (plus its angled side walls) inside the element `ref` is
 * attached to. That element is the play frame, which is the same size as the town map, so every
 * room fills the same screen space however many cells it has.
 */
export function useCellSize(cols: number, rows: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(56);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const byWidth = el.clientWidth / (cols + SIDE_RATIO * 2);
      const byHeight = el.clientHeight / rows;
      setCell(Math.max(26, Math.min(140, Math.floor(Math.min(byWidth, byHeight)))));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [cols, rows]);
  return { ref, cell };
}
