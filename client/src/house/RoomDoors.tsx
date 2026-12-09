// Doors drawn into the room: a real door in the back wall, angled doors in the side walls,
// and a doormat at the front edge (the wall nearest you isn't drawn). Click one to walk
// through; while decorating, drag one to slide it along its wall.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { footprintOf, type FurnitureItem, type PlacementDTO, type RoomType } from '@kk/shared';
import type { RoomDoor } from './doors.ts';
import { SIDE_RATIO } from './RoomView.tsx';

/** How tall a door in the back wall is, in cells. */
export const doorHeightCells = (type: Pick<RoomType, 'wallRows'>) => Math.min(type.wallRows - 0.35, 2.1);

/** True when this piece of furniture would stand in a doorway (or hang over a back-wall door). */
export function blocksDoor(item: FurnitureItem, p: PlacementDTO, door: RoomDoor, type: RoomType) {
  if (item.placement === 'rug') return false;
  const { w, h } = footprintOf(item, p.rotation);
  if (item.placement === 'wall') {
    if (door.side !== 'north') return false;
    const doorTop = Math.floor(type.wallRows - doorHeightCells(type));
    return p.x <= door.x && door.x < p.x + w && p.y + h > doorTop;
  }
  return p.x <= door.x && door.x < p.x + w && p.y <= door.y && door.y < p.y + h;
}

interface Props {
  doors: RoomDoor[];
  type: RoomType;
  cell: number;
  editing?: boolean;
  onUse?: (door: RoomDoor) => void;
  onDragStart?: (door: RoomDoor, e: ReactPointerEvent) => void;
  draggingId?: string | null;
}

export function RoomDoors({ doors, type, cell, editing, onUse, onDragStart, draggingId }: Props) {
  return (
    <>
      {doors.map((door) => (
        <Door
          key={door.id}
          door={door}
          type={type}
          cell={cell}
          editing={!!editing}
          dragging={draggingId === door.id}
          onUse={onUse}
          onDragStart={onDragStart}
        />
      ))}
    </>
  );
}

function Door({
  door,
  type,
  cell,
  editing,
  dragging,
  onUse,
  onDragStart,
}: {
  door: RoomDoor;
  type: RoomType;
  cell: number;
  editing: boolean;
  dragging: boolean;
  onUse?: (door: RoomDoor) => void;
  onDragStart?: (door: RoomDoor, e: ReactPointerEvent) => void;
}) {
  const wallH = type.wallRows * cell;
  const side = Math.round(cell * SIDE_RATIO);
  const drop = Math.round(side * 0.8);
  const label = editing ? `${door.toRoomName} door: drag it along the wall` : `Go to the ${door.toRoomName}`;
  const classes = `room-door room-door--${door.side} ${editing ? 'is-editing' : ''} ${dragging ? 'is-dragging' : ''}`;
  const handlers = {
    title: label,
    'aria-label': label,
    onPointerDown: editing
      ? (e: ReactPointerEvent) => {
          e.stopPropagation();
          e.preventDefault();
          onDragStart?.(door, e);
        }
      : (e: ReactPointerEvent) => e.stopPropagation(),
    onClick: editing ? undefined : () => onUse?.(door),
  };
  const sign = <span className="room-door__label">{door.toRoomName}</span>;

  if (door.side === 'north') {
    const h = doorHeightCells(type) * cell;
    const w = cell * 0.9;
    return (
      <button
        type="button"
        className={classes}
        style={{ left: door.x * cell + (cell - w) / 2, top: wallH - h, width: w, height: h, zIndex: 2 }}
        {...handlers}
      >
        <svg className="room-door__art" viewBox="0 0 40 84" preserveAspectRatio="none" aria-hidden>
          <rect x="1.5" y="1.5" width="37" height="82" rx="3" fill="var(--door-trim)" stroke="var(--ink)" strokeWidth="3" />
          <rect x="6" y="6" width="28" height="78" fill="var(--door-gap)" />
          <g className="room-door__panel">
            <rect x="6" y="6" width="28" height="78" fill="var(--door-wood)" stroke="var(--ink)" strokeWidth="2.5" />
            <rect x="10.5" y="11" width="19" height="26" rx="2" fill="var(--door-wood-dark)" />
            <rect x="10.5" y="43" width="19" height="34" rx="2" fill="var(--door-wood-dark)" />
            <circle cx="29" cy="47" r="2.6" fill="#ffd23f" stroke="var(--ink)" strokeWidth="1.5" />
          </g>
        </svg>
        {sign}
      </button>
    );
  }

  if (door.side === 'south') {
    const w = cell * 0.86;
    const h = cell * 0.46;
    return (
      <button
        type="button"
        className={classes}
        style={{
          left: door.x * cell + (cell - w) / 2,
          top: wallH + (type.floorRows - 1) * cell + cell * 0.5,
          width: w,
          height: h,
          zIndex: 2,
        }}
        {...handlers}
      >
        <svg className="room-door__art" viewBox="0 0 60 30" preserveAspectRatio="none" aria-hidden>
          <rect x="2" y="2" width="56" height="26" rx="6" fill="var(--door-mat)" stroke="var(--ink)" strokeWidth="3" />
          <rect x="7" y="7" width="46" height="16" rx="3" fill="none" stroke="var(--door-mat-dark)" strokeWidth="2.5" strokeDasharray="4 3" />
          <path d="M24 11 L30 19 L36 11" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {sign}
      </button>
    );
  }

  // Side walls: an angled door standing at the edge of the floor, its bottom sloping toward
  // you like the side wall's own edge does.
  const h = Math.min(1.9, type.wallRows - 0.4) * cell;
  const bottom = wallH + (door.y + 0.9) * cell;
  const W = type.cols * cell;
  const vw = side;
  const vh = h + drop;
  // Drawn as the west door; the east one is the same art flipped.
  const outer = (inset: number, y: number) => `${inset},${y + drop * (1 - inset / vw)}`;
  const frame = [outer(0, 0), outer(vw, 0), outer(vw, h), outer(0, h)].join(' ');
  const t = Math.max(2, vw * 0.16);
  const panel = [outer(t, t), outer(vw - t, t), outer(vw - t, h), outer(t, h)].join(' ');
  return (
    <button
      type="button"
      className={classes}
      style={{
        left: door.side === 'west' ? -side : W,
        top: bottom - h,
        width: side,
        height: vh,
        zIndex: 10 + (door.y + 1) * 2,
        transform: door.side === 'east' ? 'scaleX(-1)' : undefined,
      }}
      {...handlers}
    >
      <svg className="room-door__art" width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`} aria-hidden>
        <polygon points={frame} fill="var(--door-trim)" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
        <polygon points={panel} fill="var(--door-gap)" />
        <g className="room-door__panel">
          <polygon points={panel} fill="var(--door-wood)" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
          <circle cx={vw * 0.72} cy={h * 0.55 + drop * 0.25} r={Math.max(1.6, vw * 0.07)} fill="#ffd23f" stroke="var(--ink)" strokeWidth="1.2" />
        </g>
      </svg>
      {sign}
    </button>
  );
}
