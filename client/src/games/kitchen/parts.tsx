// Pieces shared by the shop shifts: the shop seen from behind the counter, customers walking
// around in it, dragging things with a finger or mouse, the ingredient tubs and the order list.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import type { KitchenMinigame } from '@kk/shared';
import { PetAvatar } from '../../art/PetAvatar.tsx';
import { Coins } from '../../components/ui.tsx';
import { OptionSwatch } from './draw.tsx';

export type Step = KitchenMinigame['steps'][number];
export type Option = Step['options'][number];

/** How long a walk takes (keep in step with the .kscene__customer transition). */
export const WALK_MS = 1100;

export const SHOP_NAME: Record<KitchenMinigame['look'], string> = { pizza: 'Toasty Paws Pizza', soda: 'Fizz Burrow' };

/**
 * Where people stand, in % of the shop view: at the counter (0), in line (1, 2), in the
 * doorway, at the pickup spot (w0-w2, waiting for their order) and walking out (exit).
 * Further back = smaller, higher up and dimmer.
 */
export const SPOTS = {
  0: { left: 50, bottom: 12, scale: 1.3, z: 30 },
  1: { left: 64, bottom: 24, scale: 0.86, z: 20 },
  2: { left: 74, bottom: 31, scale: 0.7, z: 12 },
  door: { left: 83.5, bottom: 39, scale: 0.55, z: 5 },
  w0: { left: 31, bottom: 18, scale: 1, z: 28 },
  w1: { left: 20, bottom: 23, scale: 0.9, z: 26 },
  w2: { left: 10, bottom: 27, scale: 0.82, z: 24 },
  exit: { left: -8, bottom: 16, scale: 1, z: 25 },
} as const;
export type Spot = keyof typeof SPOTS;

/** One customer. They start in the doorway and walk to their spot; they walk again when they're moved. */
export function Customer({ speciesId, colorId, spot, say, tag }: { speciesId?: string; colorId: string; spot: Spot; say?: { text: string; ok: boolean }; tag?: string }) {
  const [placed, setPlaced] = useState(false);
  const [walking, setWalking] = useState(true);
  useEffect(() => {
    // Two frames: render in the doorway first so the walk animates.
    let id = requestAnimationFrame(() => (id = requestAnimationFrame(() => setPlaced(true))));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    setWalking(true);
    const t = setTimeout(() => setWalking(false), WALK_MS);
    return () => clearTimeout(t);
  }, [spot]);
  if (!speciesId) return null;
  const at = SPOTS[placed ? spot : 'door'];
  const style = {
    left: `${at.left}%`,
    bottom: `${at.bottom}%`,
    zIndex: at.z,
    '--depth': at.scale,
    opacity: !placed || spot === 'exit' ? 0 : 1,
  } as CSSProperties;
  return (
    <div className={`kscene__customer ${spot === 'exit' ? 'is-leaving' : ''}`} style={style}>
      {/* A pose hides the face's mood, so a reacting customer drops the pose to show it. */}
      <PetAvatar speciesId={speciesId} colorId={colorId} pose={say ? undefined : walking ? 'walk' : 'idle'} mood={say ? (say.ok ? 'happy' : 'sad') : 'okay'} size={150} />
      {tag && !say && <span className="kscene__tag">{tag}</span>}
      {say && <span className={`kscene__say ${say.ok ? 'is-right' : 'is-wrong'}`}>{say.text}</span>}
    </div>
  );
}

/** The back of the shop: wall, menu board, window and the door customers come in by. */
export function ShopBackdrop({ game, doorOpen }: { game: KitchenMinigame; doorOpen: boolean }) {
  return (
    <>
      <div className="kscene__wall" />
      <div className="kscene__floor" />
      <div className="kscene__board" aria-hidden>
        <strong>{SHOP_NAME[game.look]}</strong>
        <span>{game.steps.map((s) => s.label).join(' · ')}</span>
      </div>
      <div className="kscene__window" aria-hidden />
      <div className={`kscene__door ${doorOpen ? 'is-open' : ''}`} aria-hidden>
        <div className="kscene__door-gap" />
        <div className="kscene__door-panel" />
      </div>
    </>
  );
}

/** Score pills, shown on the front of the counter. */
export function ShiftHud({ label, right, earned, timeLeft }: { label: string; right: number; earned: number; timeLeft: number }) {
  return (
    <div className="kscene__hud">
      <span className="hud-pill">{label}</span>
      <span className="hud-pill hud-pill--mint">{right} happy</span>
      <span className="hud-pill hud-pill--sun">
        <Coins amount={earned} size={16} />
      </span>
      <span className={`hud-pill ${timeLeft < 10 ? 'hud-pill--hurry' : ''}`}>{Math.ceil(timeLeft)}s</span>
    </div>
  );
}

/** Bring the whole shop and counter into view when the shift starts. */
export function useScrollIntoView() {
  const ref = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would call it as cleanup.
  useEffect(() => {
    void ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  return ref;
}

/** The shift clock: ticks a few times a second and calls onEnd once when time is up. */
export function useShiftClock(seconds: number, onEnd: () => void) {
  const started = useRef(Date.now());
  const [now, setNow] = useState(started.current);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t - started.current >= seconds * 1000) {
        clearInterval(id);
        endRef.current();
      }
    }, 150);
    return () => clearInterval(id);
  }, [seconds]);
  return { now, timeLeft: Math.max(0, seconds - (now - started.current) / 1000) };
}

/** Timers that are all cleared when the shift goes away. */
export function useTimers() {
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
}

/**
 * Dragging with a mouse or finger. Things you can pick up spread `source(payload)` on
 * themselves; places you can drop onto get `ref={zone(id)}`. On release, `onDrop` gets the
 * payload and the zone under the pointer (or null), and whether it actually moved (a plain tap
 * doesn't).
 */
export function useDrag<P>(onDrop: (payload: P, zone: string | null, moved: boolean) => void) {
  const zones = useRef(new Map<string, HTMLElement>());
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const cur = useRef<{ payload: P; sx: number; sy: number; moved: boolean } | null>(null);
  const [drag, setDrag] = useState<{ payload: P; x: number; y: number; over: string | null } | null>(null);

  const zoneAt = (x: number, y: number) => {
    for (const [id, el] of zones.current) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return id;
    }
    return null;
  };
  const zone = (id: string) => (el: HTMLElement | null) => {
    if (el) zones.current.set(id, el);
    else zones.current.delete(id);
  };
  const source = (payload: P, enabled = true) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!enabled || e.button > 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      cur.current = { payload, sx: e.clientX, sy: e.clientY, moved: false };
      setDrag({ payload, x: e.clientX, y: e.clientY, over: null });
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const c = cur.current;
      if (!c) return;
      if (Math.hypot(e.clientX - c.sx, e.clientY - c.sy) > 6) c.moved = true;
      setDrag({ payload: c.payload, x: e.clientX, y: e.clientY, over: zoneAt(e.clientX, e.clientY) });
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const c = cur.current;
      cur.current = null;
      setDrag(null);
      if (c) dropRef.current(c.payload, zoneAt(e.clientX, e.clientY), c.moved);
    },
    onPointerCancel: () => {
      cur.current = null;
      setDrag(null);
    },
  });
  return { drag, zone, source };
}

export type DragHandlers = ReturnType<ReturnType<typeof useDrag<unknown>>['source']>;

/** What's in hand while dragging, following the pointer. */
export function DragGhost({ x, y, over, children }: { x: number; y: number; over: boolean; children: ReactNode }) {
  return (
    <div className={`kdrag ${over ? 'is-over' : ''}`} style={{ left: x, top: y }} aria-hidden>
      {children}
    </div>
  );
}

/** Trays of ingredient tubs. Each tub is something to drag; Enter or Space adds it for keyboard players. */
export function Trays({
  steps,
  side,
  picks,
  enabled,
  thing,
  liftedId,
  source,
  onKeyAdd,
}: {
  steps: Step[];
  side: 'left' | 'right';
  picks: Record<string, string[]>;
  enabled: boolean;
  thing: string;
  liftedId?: string;
  source: (o: Option) => DragHandlers;
  onKeyAdd: (o: Option) => void;
}) {
  return (
    <div className={`kcounter__tubs kcounter__tubs--${side}`}>
      {steps.map((step) => (
        <div key={step.id} className="kcounter__tray">
          <span className="kcounter__tray-label">
            {step.label}
            {step.pick === 'many' && <small> up to {step.max}</small>}
          </span>
          <div className="kcounter__tray-tubs">
            {step.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className={`kcounter__tub ${picks[step.id]?.includes(o.id) ? 'is-on' : ''} ${liftedId === o.id ? 'is-lifted' : ''}`}
                disabled={!enabled}
                aria-label={`${o.name}: drag onto the ${thing}`}
                {...source(o)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onKeyAdd(o);
                  }
                }}
              >
                <span className="kcounter__tub-bowl">
                  <OptionSwatch option={o} size={38} />
                </span>
                <span className="kcounter__tub-name">{o.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** An order written out step by step, with a little picture of each thing. */
export function OrderList({ steps, order, options, size = 20 }: { steps: Step[]; order: string[][]; options: Map<string, Option>; size?: number }) {
  return (
    <ul className="korder">
      {steps.map((step, k) => (
        <li key={step.id}>
          <span className="korder__label">{step.label}</span>
          {order[k]!.length === 0 ? (
            <span className="muted">nothing extra</span>
          ) : (
            order[k]!.map((id) => (
              <span key={id} className="korder__item">
                <OptionSwatch option={options.get(id)!} size={size} />
                {options.get(id)!.name}
              </span>
            ))
          )}
        </li>
      ))}
    </ul>
  );
}

/** Puts an ingredient into the picks. "Pick one" steps swap; "many" steps add, dropping the oldest past the max. */
export function addPick(picks: Record<string, string[]>, step: Step, optionId: string) {
  const now = picks[step.id] ?? [];
  if (step.pick === 'one') return { ...picks, [step.id]: [optionId] };
  if (now.includes(optionId)) return picks;
  return { ...picks, [step.id]: [...(now.length >= step.max ? now.slice(1) : now), optionId] };
}

/** Whether every "pick one" step has its pick (the pizza has sauce and cheese, the cup has a size...). */
export const isComplete = (steps: Step[], picks: Record<string, string[]>) =>
  steps.every((s) => s.pick === 'many' || (picks[s.id]?.length ?? 0) === 1);

/** The hint when someone taps a tub instead of dragging it. */
export const dragHint = (o: Option, thing: string) =>
  ['small', 'medium', 'large'].includes(o.art) ? `Drag a ${o.name.toLowerCase()} cup onto the counter!` : `Drag the ${o.name.toLowerCase()} onto the ${thing}!`;
