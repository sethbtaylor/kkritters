// The townsfolk walking around the map. They move every frame (from the clock), so their spots
// are set straight on the elements instead of through React.
import { useEffect, useRef } from 'react';
import { useCatalogLookup } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { NPCS, npcAt } from '../town/npcs.ts';
import { depth, PET_CELLS } from './StreetWalkers.tsx';

interface Props {
  cell: number;
  /** npc id -> what they're saying right now. */
  saying: Record<string, string>;
  onTalk: (npcId: string) => void;
}

export function TownNpcs({ cell, saying, onTalk }: Props) {
  const catalog = useCatalogLookup();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const flips = useRef(new Map<string, HTMLDivElement>());
  const size = PET_CELLS * cell;

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const now = Date.now();
      for (const npc of NPCS) {
        const el = refs.current.get(npc.id);
        if (!el) continue;
        const at = npcAt(npc, now);
        el.style.left = `${at.x * cell - size / 2}px`;
        el.style.top = `${at.y * cell - size * 0.965}px`;
        el.style.zIndex = String(depth(at.y));
        const flip = flips.current.get(npc.id);
        if (flip) flip.style.transform = at.facing < 0 ? 'scaleX(-1)' : '';
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [cell, size]);

  return (
    <>
      {NPCS.map((npc) => {
        const colorId = catalog?.speciesById(npc.speciesId)?.colorIds?.[0] ?? catalog?.colors[0]?.id ?? '';
        return (
          <button
            key={npc.id}
            ref={(el) => {
              if (el) refs.current.set(npc.id, el);
              else refs.current.delete(npc.id);
            }}
            className="town__walker town__npc"
            style={{ width: size }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onTalk(npc.id)}
            aria-label={`Say hi to ${npc.name}`}
          >
            {saying[npc.id] && <span className="place__bubble place__bubble--chat">{saying[npc.id]}</span>}
            <span className="town__name town__name--npc">{npc.name}</span>
            <div
              ref={(el) => {
                if (el) flips.current.set(npc.id, el);
                else flips.current.delete(npc.id);
              }}
            >
              <PetAvatar speciesId={npc.speciesId} colorId={colorId} pose="walk" size={size} />
            </div>
          </button>
        );
      })}
    </>
  );
}
