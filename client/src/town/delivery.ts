// Riding the delivery bike around the real town: a round the Pizza shop's bike fixture started
// plays out on the live town map, not a page of its own. This hook holds the round's state
// (score, timer, who ordered what) and is driven by the town's own per-frame loop via `tick`.
import { useEffect, useRef, useState } from 'react';
import { townMemory } from './memory.ts';

/** How much faster than walking the bike goes. */
export const DELIVERY_SPEED_MULT = 1.6;

/** Civic buildings a delivery can target: every storefront except the pizza shop itself. */
export const DELIVERY_TARGETS: { id: string; name: string }[] = [
  { id: 'ride_shop', name: 'The Ride Shop' },
  { id: 'treats', name: 'Treat Trail' },
  { id: 'furniture', name: 'Nook & Nettle' },
  { id: 'clothes', name: 'Thread & Thimble' },
  { id: 'doctor', name: "Dr. Pebble’s Clinic" },
  { id: 'post_office', name: 'Post Office' },
  { id: 'arcade', name: 'The Arcade' },
  { id: 'job_office', name: 'Job Office' },
  { id: 'adoption', name: 'Adoption Center' },
  { id: 'real_estate', name: 'Real Estate Office' },
  { id: 'soda', name: 'Fizz Burrow' },
];

export interface DeliveryTopping {
  id: string;
  name: string;
  color: string;
}

export interface DeliveryHud {
  active: boolean;
  score: number;
  secondsLeft: number;
  targetId: string | null;
  topping: DeliveryTopping | null;
}

const IDLE: DeliveryHud = { active: false, score: 0, secondsLeft: 0, targetId: null, topping: null };

interface Round {
  sessionId: string;
  score: number;
  targetId: string;
  topping: DeliveryTopping;
  msLeft: number;
}

function pick<T>(items: readonly T[], not?: T): T {
  const options = not === undefined ? items : items.filter((i) => i !== not);
  return options[Math.floor(Math.random() * options.length)]!;
}

const targetById = (id: string) => DELIVERY_TARGETS.find((t) => t.id === id)!;

interface Options {
  /** Which place's door you're standing at (a DELIVERY_TARGETS id), if any. Works on either map. */
  doorIdAt: (x: number, y: number) => string | null;
  toppings: DeliveryTopping[];
  roundSeconds: number;
  onFinish: (sessionId: string, score: number) => void;
}

export function useDeliveryMode({ doorIdAt, toppings, roundSeconds, onFinish }: Options) {
  const round = useRef<Round | null>(null);
  const [hud, setHud] = useState<DeliveryHud>(IDLE);
  const hudRef = useRef(hud);
  hudRef.current = hud;
  // Read from inside the town's long-lived per-frame loop without restarting it.
  const activeRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const toppingsRef = useRef(toppings);
  toppingsRef.current = toppings;
  const doorIdAtRef = useRef(doorIdAt);
  doorIdAtRef.current = doorIdAt;

  const sync = () => {
    const r = round.current;
    const next: DeliveryHud = r
      ? { active: true, score: r.score, secondsLeft: Math.max(0, Math.ceil(r.msLeft / 1000)), targetId: r.targetId, topping: r.topping }
      : IDLE;
    activeRef.current = next.active;
    const h = hudRef.current;
    if (next.active !== h.active || next.score !== h.score || next.secondsLeft !== h.secondsLeft || next.targetId !== h.targetId) {
      hudRef.current = next;
      setHud(next);
    }
  };

  const finish = () => {
    const r = round.current;
    if (!r) return;
    round.current = null;
    sync();
    onFinishRef.current(r.sessionId, r.score);
  };

  const start = (sessionId: string) => {
    const ts = toppingsRef.current;
    if (!ts.length || round.current) return;
    round.current = {
      sessionId,
      score: 0,
      targetId: pick(DELIVERY_TARGETS).id,
      topping: pick(ts),
      msLeft: roundSeconds * 1000,
    };
    sync();
  };

  // Pick up a round the shop's bike fixture started, once, when the street loads.
  useEffect(() => {
    const pending = townMemory.pendingDelivery;
    if (!pending) return;
    townMemory.pendingDelivery = null;
    start(pending.sessionId);
    // Runs once, on mount, to consume the flag left behind by the shop fixture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Called once per map frame with the pet's current position (cells on the town map, pixels on the world map). */
  const tick = (dtSeconds: number, x: number, y: number) => {
    const r = round.current;
    if (!r) return;
    r.msLeft -= dtSeconds * 1000;
    if (r.msLeft <= 0) {
      finish();
      return;
    }
    if (doorIdAtRef.current(x, y) === r.targetId) {
      r.score++;
      r.targetId = pick(DELIVERY_TARGETS, targetById(r.targetId)).id;
      r.topping = pick(toppingsRef.current, r.topping);
    }
    sync();
  };

  return { hud, tick, endEarly: finish, activeRef };
}
