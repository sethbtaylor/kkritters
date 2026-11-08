// The Ferris wheel on the town map: the wheel turns with the clock (so everyone sees the same
// turn), and its seats stay upright. Riders (you, and other players) sit in their seat.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { TownWalkerDTO } from '@kk/shared';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import type { WalkerStore } from '../lib/chat.ts';
import { FERRIS, ferrisAngle } from '../town/map.ts';
import { depth } from './StreetWalkers.tsx';

/** The wheel picture's rim is at this share of its half-width. */
const RIM = 124 / 140;
const SEAT_CELLS = 1.35;

interface Rider {
  seat: number;
  name: string | null;
  pet: TownWalkerDTO['pet'];
}

interface Props {
  cell: number;
  store: WalkerStore;
  meId: string | undefined;
  /** You, if you're riding. */
  me: Rider | null;
}

export function FerrisWheel({ cell, store, meId, me }: Props) {
  const { data: manifest } = useManifest();
  const walkers = useSyncExternalStore(store.subscribe, store.get);
  const riders = useMemo(() => {
    const list: Rider[] = [];
    for (const w of walkers.values()) if (w.userId !== meId && typeof w.seat === 'number') list.push({ seat: w.seat, name: w.displayName, pet: w.pet });
    if (me) list.push(me);
    return list;
  }, [walkers, meId, me]);
  const wheelRef = useRef<HTMLImageElement>(null);
  const seatRefs = useRef<(HTMLDivElement | null)[]>([]);
  const radius = (FERRIS.size / 2) * cell;
  const wheelW = (FERRIS.size / RIM) * cell;
  const seatW = SEAT_CELLS * cell;

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const a = ferrisAngle(Date.now());
      if (wheelRef.current) wheelRef.current.style.transform = `translate(-50%, -50%) rotate(${a}rad)`;
      seatRefs.current.forEach((el, i) => {
        if (!el) return;
        const t = a + (i * Math.PI * 2) / FERRIS.seats;
        el.style.transform = `translate(${Math.cos(t) * radius - seatW / 2}px, ${Math.sin(t) * radius}px)`;
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [radius, seatW]);

  const src = (key: string) => {
    const s = manifest?.ui[key]?.src;
    return s ? assetUrl(s) : undefined;
  };
  const seatSrc = src('ferris-seat');
  return (
    <div className="ferris" style={{ left: FERRIS.x * cell, top: (FERRIS.base - FERRIS.hub) * cell, zIndex: depth(FERRIS.base) - 1 }} aria-hidden>
      {src('ferris-wheel') && <img ref={wheelRef} className="ferris__wheel" src={src('ferris-wheel')} alt="" draggable={false} style={{ width: wheelW }} />}
      {Array.from({ length: FERRIS.seats }, (_, i) => {
        const rider = riders.find((r) => r.seat === i);
        return (
          <div key={i} className="ferris__seat" ref={(el) => void (seatRefs.current[i] = el)} style={{ width: seatW }}>
            {rider && (
              <>
                {rider.name && <span className="town__name ferris__name">{rider.name}</span>}
                <span className="ferris__rider">
                  <PetAvatar speciesId={rider.pet.speciesId} colorId={rider.pet.colorId} outfit={rider.pet.outfit} pose="idle" size={seatW * 0.64} />
                </span>
              </>
            )}
            {seatSrc && <img className="ferris__seat-art" src={seatSrc} alt="" draggable={false} />}
          </div>
        );
      })}
    </div>
  );
}
