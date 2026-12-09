// You, walking around your home. Arrow keys / WASD move the selected pet around the room,
// sliding along furniture like the ambient pets do; stepping onto a doorway cell (see doors.ts)
// switches rooms. Purely a client-side view - no stats change just by walking.
import { useEffect, useMemo, useRef, useState } from 'react';
import { footprintOf, type PetDTO, type PlacementDTO, type RoomType } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import type { RoomDoor } from './doors.ts';

const WALK_SPEED = 3; // cells per second
const MOVE_KEYS = new Set(['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd']);

interface Cell {
  x: number;
  y: number;
}

interface Props {
  pet: PetDTO;
  type: RoomType;
  placements: PlacementDTO[];
  cell: number;
  start: Cell;
  doors: RoomDoor[];
  onUseDoor: (toRoomTypeId: string) => void;
}

export function RoomWalker({ pet, type, placements, cell, start, doors, onUseDoor }: Props) {
  const catalog = useCatalogLookup();
  const [, setFrame] = useState(0);

  const blocked = useMemo(() => {
    const set = new Set<string>();
    for (const p of placements) {
      const item = catalog?.item(p.itemId);
      if (item?.category !== 'furniture' || item.placement !== 'floor') continue;
      const { w, h } = footprintOf(item, p.rotation);
      for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) set.add(`${p.x + dx}:${p.y + dy}`);
    }
    return set;
  }, [placements, catalog]);

  const isFree = (x: number, y: number) =>
    x >= 0.15 && y >= 0.15 && x <= type.cols - 0.15 && y <= type.floorRows - 0.15 && !blocked.has(`${Math.floor(x)}:${Math.floor(y)}`);

  const pos = useRef({ cx: start.x + 0.5, cy: start.y + 0.5 });
  const facing = useRef<1 | -1>(1);
  const moving = useRef(false);
  // If we happen to spawn right on a doorway, don't let it fire again until we've stepped off it.
  const usedDoor = useRef<string | null>(doors.find((d) => d.x === start.x && d.y === start.y)?.id ?? null);
  const keys = useRef(new Set<string>());

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.target as HTMLElement).tagName === 'INPUT' || !MOVE_KEYS.has(key)) return;
      keys.current.add(key);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const k = keys.current;
      const dx = (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0);
      const dy = (k.has('arrowdown') || k.has('s') ? 1 : 0) - (k.has('arrowup') || k.has('w') ? 1 : 0);
      const wasMoving = moving.current;
      moving.current = dx !== 0 || dy !== 0;
      if (moving.current) {
        const len = Math.hypot(dx, dy) || 1;
        const step = (WALK_SPEED * dt) / len;
        const p = pos.current;
        const nx = p.cx + dx * step;
        const ny = p.cy + dy * step;
        if (isFree(nx, p.cy)) p.cx = nx;
        if (isFree(p.cx, ny)) p.cy = ny;
        if (dx !== 0) facing.current = dx > 0 ? 1 : -1;

        const atX = Math.floor(p.cx);
        const atY = Math.floor(p.cy);
        const door = doors.find((d) => d.x === atX && d.y === atY);
        if (door) {
          if (usedDoor.current !== door.id) {
            usedDoor.current = door.id;
            onUseDoor(door.toRoomTypeId);
            return; // this room is about to be swapped out; no point scheduling another tick
          }
        } else {
          usedDoor.current = null;
        }
      }
      if (wasMoving || moving.current) setFrame((f) => (f + 1) % 1_000_000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [doors, onUseDoor]);

  const { cx, cy } = pos.current;
  const size = Math.round(cell * 1.7);
  const z = 10 + (Math.floor(cy) + 1) * 2 + 1;
  const feetY = (type.wallRows + cy) * cell;
  const left = Math.max(0, Math.min(type.cols * cell - size, cx * cell - size / 2));

  return (
    <button
      type="button"
      className="room-pet is-selected"
      style={{ left, top: feetY - size * 0.965, width: size, height: size, zIndex: z }}
      aria-label={pet.name}
      tabIndex={-1}
    >
      <span className="room-pet__marker" aria-hidden />
      <span className="room-pet__flip" style={{ transform: facing.current < 0 ? 'scaleX(-1)' : undefined }}>
        <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} pose={moving.current ? 'walk' : 'idle'} sick={pet.sick} size={size} />
      </span>
      <span className="room-pet__name">{pet.name}</span>
    </button>
  );
}
