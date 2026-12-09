// Draws one room: wallpaper, floor and furniture in 2.5D (lower rows in front).
// Pets are passed in as children so the same view works in the editor and when visiting.
import { forwardRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { footprintOf, type FurnitureItem, type GardenCropDTO, type PlacementDTO, type RoomType } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { InlineSvg } from '../art/InlineSvg.tsx';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { useNow } from '../lib/hooks.ts';

export interface DraftPlacement extends PlacementDTO {
  key: string;
}

export interface Ghost extends PlacementDTO {
  valid: boolean;
}

/** Width of each angled side wall, as a fraction of a grid cell. */
export const SIDE_RATIO = 0.7;

/** Stable id for a placed item (used for remembering toggles like a lamp being on). */
export const spotKey = (p: PlacementDTO) => `${p.itemId}@${p.x},${p.y}`;

interface Props {
  type: RoomType;
  wallpaperId: string | null;
  floorId: string | null;
  placements: DraftPlacement[];
  cell: number;
  editing?: boolean;
  selectedKey?: string | null;
  /** Placement being dragged: hidden from its old spot. */
  draggingKey?: string | null;
  ghost?: Ghost | null;
  onItemPointerDown?: (key: string, e: PointerEvent) => void;
  onBackgroundPointerDown?: (e: PointerEvent) => void;
  /** View mode: furniture was clicked. */
  onItemClick?: (placement: DraftPlacement, item: FurnitureItem, e: PointerEvent) => void;
  /** Spot keys of furniture switched "on" (lamp lit, curtains closed). */
  toggled?: Set<string>;
  /** Spot keys currently doing their little animation. */
  active?: Set<string>;
  crops?: GardenCropDTO[];
  /** Look up placed things that aren't catalog items (shop shelves, counters). Defaults to the catalog. */
  furnitureOf?: (id: string) => FurnitureItem | undefined;
  /** Picture for a placed thing. Defaults to the item's art in the sprite manifest. */
  artOf?: (id: string) => string | undefined;
  children?: ReactNode;
}

const mirrored = (rotation: number) => rotation === 180 || rotation === 270;

/** Where a floor/wall item sits in pixels, and how far up it draws. Shared with the pets layer. */
export function itemBox(item: FurnitureItem, p: PlacementDTO, cell: number, wallRows: number) {
  const { w, h } = footprintOf(item, p.rotation);
  const top = item.placement === 'wall' ? p.y * cell : (wallRows + p.y) * cell;
  const footprint = { left: p.x * cell, top, width: w * cell, height: h * cell };
  // Floor furniture stands up out of its footprint by one row; wall art and rugs fit exactly.
  const sprite = item.placement === 'floor' ? { ...footprint, top: top - cell, height: (h + 1) * cell } : footprint;
  const z = item.placement === 'rug' ? 2 : item.placement === 'wall' ? 3 : 10 + (p.y + h) * 2;
  return { footprint, sprite, z, w, h };
}

export const RoomView = forwardRef<HTMLDivElement, Props>(function RoomView(
  {
    type,
    wallpaperId,
    floorId,
    placements,
    cell,
    editing,
    selectedKey,
    draggingKey,
    ghost,
    onItemPointerDown,
    onBackgroundPointerDown,
    onItemClick,
    toggled,
    active,
    crops = [],
    furnitureOf: lookupFurniture,
    artOf,
    children,
  },
  ref,
) {
  const catalog = useCatalogLookup();
  const { data: manifest } = useManifest();
  const now = useNow(1000);
  const wallH = type.wallRows * cell;
  const floorH = type.floorRows * cell;

  const roomArt = manifest?.rooms[type.id];
  const wallTile = (wallpaperId && manifest?.items[wallpaperId]?.tile) || roomArt?.wall;
  const floorTile = (floorId && manifest?.items[floorId]?.tile) || roomArt?.floor;
  const fullWall = !wallpaperId && roomArt?.wallFit === 'full';
  // Outdoor rooms: one wide picture across the whole wall (and round onto the side walls), not a tile.
  const scene = !wallpaperId && roomArt?.wallFit === 'scene';
  const sceneSize = `auto ${wallH}px`;

  const wallStyle: CSSProperties = scene
    ? {
        height: wallH,
        backgroundImage: wallTile ? `url(${assetUrl(wallTile)})` : undefined,
        backgroundSize: sceneSize,
        backgroundRepeat: 'repeat-x',
        backgroundPosition: 'center top',
      }
    : {
        height: wallH,
        backgroundImage: wallTile ? `url(${assetUrl(wallTile)})` : undefined,
        backgroundSize: fullWall ? `${cell}px ${wallH}px` : `${cell}px ${cell}px`,
      };
  const floorStyle: CSSProperties = {
    top: wallH,
    height: floorH,
    backgroundImage: floorTile ? `url(${assetUrl(floorTile)})` : undefined,
    backgroundSize: `${cell}px ${cell}px`,
  };

  const furnitureOf = (id: string) => {
    if (lookupFurniture) return lookupFurniture(id);
    const item = catalog?.item(id);
    return item?.category === 'furniture' ? item : undefined;
  };
  const srcOf = (id: string) => (artOf ? artOf(id) : manifest?.items[id]?.src);

  // Angled side walls + floor wedges outside the grid give the room depth.
  const W = type.cols * cell;
  const H = wallH + floorH;
  const side = Math.round(cell * SIDE_RATIO);
  const drop = Math.round(side * 0.8); // how far the side wall's bottom edge slopes toward the viewer
  const sideStyle = (tile: string | undefined, size: string, offsetX: number): CSSProperties => ({
    backgroundImage: tile ? `url(${assetUrl(tile)})` : undefined,
    backgroundSize: size,
    backgroundPosition: `${offsetX}px 0`,
  });
  const wallSize = fullWall ? `${cell}px ${wallH}px` : `${cell}px ${cell}px`;
  const floorSize = `${cell}px ${cell}px`;
  // A side wall carries on the picture from where the back wall's edge leaves off; below the
  // picture (the bit that slopes down toward you) it shows the floor, like ground.
  const sceneSide = (offset: string): CSSProperties => ({
    backgroundImage: [wallTile && `url(${assetUrl(wallTile)})`, floorTile && `url(${assetUrl(floorTile)})`].filter(Boolean).join(', ') || undefined,
    backgroundSize: `${sceneSize}, ${floorSize}`,
    backgroundRepeat: 'repeat-x, repeat',
    backgroundPosition: `${offset} 0, 0 0`,
  });
  const leftWall = scene ? sceneSide(`calc(50% + ${(side + W) / 2}px)`) : sideStyle(wallTile, wallSize, side);
  const rightWall = scene ? sceneSide(`calc(50% - ${(side + W) / 2}px)`) : sideStyle(wallTile, wallSize, 0);

  return (
    <div className="room-box" style={{ width: W + side * 2, height: H }}>
      <div
        className="room-box__side room-box__side--wall"
        style={{ left: 0, top: 0, width: side, height: wallH + drop, ...leftWall, clipPath: `polygon(0 0, 100% 0, 100% ${wallH}px, 0 ${wallH + drop}px)` }}
      />
      <div
        className="room-box__side room-box__side--wall"
        style={{ right: 0, top: 0, width: side, height: wallH + drop, ...rightWall, clipPath: `polygon(0 0, 100% 0, 100% ${wallH + drop}px, 0 ${wallH}px)` }}
      />
      <div
        className="room-box__side room-box__side--floor"
        style={{ left: 0, top: wallH, width: side, height: floorH, ...sideStyle(floorTile, floorSize, side), clipPath: `polygon(100% 0, 100% 100%, 0 100%, 0 ${drop}px)` }}
      />
      <div
        className="room-box__side room-box__side--floor"
        style={{ right: 0, top: wallH, width: side, height: floorH, ...sideStyle(floorTile, floorSize, 0), clipPath: `polygon(0 0, 100% ${drop}px, 100% 100%, 0 100%)` }}
      />
      {!scene && <svg className="room-box__seams" width={W + side * 2} height={H} aria-hidden>
        <path
          d={`M${side} 0 V${wallH} L0 ${wallH + drop} M${side + W} 0 V${wallH} L${W + side * 2} ${wallH + drop}`}
          fill="none"
          stroke="rgba(42,35,80,.35)"
          strokeWidth="2.5"
        />
      </svg>}

    <div
      ref={ref}
      className={`room ${editing ? 'room--editing' : ''} ${onItemClick ? 'room--interactive' : ''}`}
      style={{ left: side, width: W, height: H }}
      onPointerDown={onBackgroundPointerDown}
    >
      <div className="room__wall" style={wallStyle} />
      {!scene && <div className="room__baseboard" style={{ top: wallH - 4 }} />}
      <div className="room__floor" style={floorStyle} />
      {editing && (
        <>
          <div className="room__grid" style={{ height: wallH, backgroundSize: `${cell}px ${cell}px` }} />
          <div className="room__grid" style={{ top: wallH, height: floorH, backgroundSize: `${cell}px ${cell}px` }} />
        </>
      )}

      {placements.map((p) => {
        const item = furnitureOf(p.itemId);
        if (!item || p.key === draggingKey) return null;
        const spot = spotKey(p);
        return (
          <PlacedItem
            key={p.key}
            item={item}
            placement={p}
            src={srcOf(p.itemId)}
            cell={cell}
            wallRows={type.wallRows}
            selected={p.key === selectedKey}
            editing={!!editing}
            toggled={toggled?.has(spot)}
            active={active?.has(spot)}
            crop={crops.find((c) => c.x === p.x && c.y === p.y)}
            now={now}
            onPointerDown={
              editing && onItemPointerDown
                ? (e) => onItemPointerDown(p.key, e)
                : onItemClick
                  ? (e) => {
                      e.stopPropagation();
                      onItemClick(p, item, e);
                    }
                  : undefined
            }
          />
        );
      })}

      {ghost && furnitureOf(ghost.itemId) && (
        <PlacedItem
          item={furnitureOf(ghost.itemId)!}
          placement={ghost}
          src={srcOf(ghost.itemId)}
          cell={cell}
          wallRows={type.wallRows}
          ghost={ghost.valid ? 'ok' : 'bad'}
          editing
        />
      )}

      {children}
    </div>
    </div>
  );
});

function PlacedItem({
  item,
  placement,
  src,
  cell,
  wallRows,
  selected,
  editing,
  ghost,
  toggled,
  active,
  crop,
  now,
  onPointerDown,
}: {
  item: FurnitureItem;
  placement: PlacementDTO;
  src?: string;
  cell: number;
  wallRows: number;
  selected?: boolean;
  editing: boolean;
  ghost?: 'ok' | 'bad';
  toggled?: boolean;
  active?: boolean;
  crop?: GardenCropDTO;
  now?: number;
  onPointerDown?: (e: PointerEvent) => void;
}) {
  const { footprint, sprite, z } = itemBox(item, placement, cell, wallRows);
  const layer = item.placement;
  const flip = mirrored(placement.rotation) ? 'scaleX(-1)' : undefined;
  const fit = layer === 'rug' ? 'none' : layer === 'floor' ? 'xMidYMax meet' : 'xMidYMid meet';
  const classes = [
    'room__item',
    `room__item--${layer}`,
    selected && 'is-selected',
    toggled && 'is-toggled',
    active && 'is-active',
    ghost && `room__item--ghost room__item--${ghost}`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      {(editing || ghost) && layer !== 'wall' && (
        <div
          className={`room__footprint ${selected ? 'is-selected' : ''} ${ghost ? `room__footprint--${ghost}` : ''}`}
          style={{ ...footprint, zIndex: ghost ? 499 : 1 }}
        />
      )}
      <div className={classes} style={{ ...sprite, zIndex: ghost ? 500 : z }} onPointerDown={onPointerDown} title={item.name}>
        {src &&
          (src.endsWith('.svg') ? (
            <InlineSvg src={assetUrl(src)} className="room__svg" preserveAspectRatio={fit} style={{ transform: flip }} />
          ) : (
            <img src={assetUrl(src)} alt={item.name} draggable={false} style={{ transform: flip }} />
          ))}
        {crop && <span className={`room__crop ${cropReady(crop, now ?? Date.now()) ? 'is-ripe' : ''}`} aria-hidden>{cropReady(crop, now ?? Date.now()) ? crop.seedId.includes('moonberry') ? '🫐' : '🥕' : '🌱'}</span>}
      </div>
    </>
  );
}

function cropReady(crop: GardenCropDTO, now: number) {
  const minutes = crop.seedId === 'food.moonberry_seeds' ? 5 : 2;
  return now >= new Date(crop.plantedAt).getTime() + minutes * 60_000;
}
