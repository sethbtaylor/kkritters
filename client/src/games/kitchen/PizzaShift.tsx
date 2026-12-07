// Pizza Shift: the oven kitchen. Customers step up to the counter and order; their ticket goes on
// the rail and they wait at the pickup spot, so up to `maxTickets` orders are open at once. You
// drag toppings onto the dough, slide the pizza into a free oven, and drag it out onto the right
// ticket when it's golden. Left in too long, it burns. Raw or burnt pizzas don't count.
import { useEffect, useMemo, useRef, useState } from 'react';
import { kitchenCustomer, kitchenOrder, sameOrder, type KitchenMinigame } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { KitchenPicture, OptionSwatch } from './draw.tsx';
import {
  addPick,
  Customer,
  DragGhost,
  dragHint,
  isComplete,
  OrderList,
  ShiftHud,
  ShopBackdrop,
  Trays,
  useDrag,
  useScrollIntoView,
  useShiftClock,
  useTimers,
  WALK_MS,
  type Option,
  type Spot,
} from './parts.tsx';

interface Props {
  game: KitchenMinigame;
  seed: number;
  onEnd: (served: (string[] | null)[]) => void;
}

type Ovens = NonNullable<KitchenMinigame['ovens']>;
type Doneness = 'raw' | 'ready' | 'burnt';
interface InOven {
  made: string[];
  /** When it went in (ms). */
  at: number;
}
type Payload = { kind: 'ingredient'; option: Option } | { kind: 'board' } | { kind: 'oven'; slot: number };

/** How long the front customer talks before their ticket goes up. */
const ORDER_MS = 1600;
/** How long a served customer reacts before walking out. */
const REACT_MS = 1300;
const LINE = 3;

const doneness = (ovens: Ovens, p: InOven, now: number): Doneness => {
  const s = (now - p.at) / 1000;
  return s < ovens.bakeSeconds ? 'raw' : s < ovens.burnSeconds ? 'ready' : 'burnt';
};

export function PizzaShift({ game, seed, onEnd }: Props) {
  const ovens = game.ovens!;
  const catalog = useCatalogLookup()!;
  const later = useTimers();
  const rootRef = useScrollIntoView();

  /** The customer at the front of the line (hasn't ordered yet). Everyone before them has ordered. */
  const [front, setFront] = useState(0);
  /** Which customer has made it to the counter (so a customer still walking up can't order). */
  const [arrivedFor, setArrivedFor] = useState(-1);
  const arrived = arrivedFor === front;
  const [ordering, setOrdering] = useState(false);
  const [doorOpen, setDoorOpen] = useState(true);
  /** Customers waiting for their pizza, oldest first, each with their own pickup spot. */
  const [tickets, setTickets] = useState<{ i: number; slot: number }[]>([]);
  /** Customers who just got their pizza, reacting at their pickup spot. */
  const [reactions, setReactions] = useState<Record<number, { text: string; ok: boolean; slot: number }>>({});
  const [leaving, setLeaving] = useState<number[]>([]);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [inOven, setInOven] = useState<(InOven | null)[]>(() => Array.from({ length: ovens.count }, () => null));
  const [right, setRight] = useState(0);
  const [hint, setHint] = useState('');
  /** What each customer got (null = nothing that counts). */
  const results = useRef(new Map<number, string[] | null>());
  const frontRef = useRef(0);
  frontRef.current = front;
  const ended = useRef(false);

  const end = () => {
    if (ended.current) return;
    ended.current = true;
    // One entry per customer who ordered; the server re-makes each order and checks it.
    onEnd(Array.from({ length: frontRef.current }, (_, i) => results.current.get(i) ?? null));
  };
  const { now, timeLeft } = useShiftClock(game.roundSeconds, end);

  const options = useMemo(() => new Map(game.steps.flatMap((s) => s.options.map((o) => [o.id, o] as const))), [game]);
  const stepOf = useMemo(() => new Map(game.steps.flatMap((s) => s.options.map((o) => [o.id, s] as const))), [game]);
  const species = catalog.species;
  const customerAt = (i: number) => species[kitchenCustomer(seed, i, species.length)];
  const colorOf = (i: number) => customerAt(i)?.colorIds?.[0] ?? catalog.colors[0]!.id;
  const made = game.steps.flatMap((s) => picks[s.id] ?? []);
  const boardReady = isComplete(game.steps, picks);
  const earned = Math.min(right * game.coinsPerOrder, game.maxCoinsPerRound);
  const full = tickets.length >= game.maxTickets;
  const half = Math.ceil(game.steps.length / 2);

  // A new customer reaches the counter each time the line moves up.
  useEffect(() => {
    setDoorOpen(true);
    const who = front;
    later(() => setArrivedFor(who), front === 0 ? WALK_MS + 150 : WALK_MS);
    later(() => setDoorOpen(false), WALK_MS + 400);
  }, [front]);

  // Once they're at the counter and there's room on the rail, they say their order; then the
  // ticket goes up and they step over to the pickup spot.
  useEffect(() => {
    if (!arrived || ordering || full || ended.current) return;
    setOrdering(true);
    const who = front;
    later(() => {
      setTickets((t) => {
        // The first pickup spot nobody is standing on.
        const used = new Set([...t.map((x) => x.slot), ...Object.values(reactionsRef.current).map((r) => r.slot)]);
        const slot = [0, 1, 2].find((s) => !used.has(s)) ?? 2;
        return [...t, { i: who, slot }];
      });
      setOrdering(false);
      setFront(who + 1);
    }, ORDER_MS);
  }, [arrived, ordering, full, front]);
  const reactionsRef = useRef(reactions);
  reactionsRef.current = reactions;

  const say = (msg: string) => setHint(msg);

  const serve = (slot: number, customer: number) => {
    const pizza = inOven[slot];
    if (!pizza) return;
    const state = doneness(ovens, pizza, Date.now());
    const ok = state === 'ready' && sameOrder(kitchenOrder(game, seed, customer), pizza.made);
    // Raw or burnt pizzas count as nothing; a baked wrong pizza is sent so the server sees it was wrong.
    results.current.set(customer, state === 'ready' ? pizza.made : null);
    if (ok) setRight((n) => n + 1);
    setInOven((o) => o.map((p, k) => (k === slot ? null : p)));
    const pickup = tickets.find((t) => t.i === customer)?.slot ?? 0;
    setTickets((t) => t.filter((c) => c.i !== customer));
    const text = ok ? `Yum! +${game.coinsPerOrder}` : state === 'burnt' ? "Eww, it's burnt!" : state === 'raw' ? "It's not cooked!" : "That's not my order!";
    setReactions((r) => ({ ...r, [customer]: { text, ok, slot: pickup } }));
    later(() => {
      setReactions(({ [customer]: _, ...r }) => r);
      setLeaving((l) => [...l, customer]);
    }, REACT_MS);
    later(() => setLeaving((l) => l.filter((c) => c !== customer)), REACT_MS + WALK_MS);
  };

  const { drag, zone, source } = useDrag<Payload>((p, at, moved) => {
    if (ended.current) return;
    if (p.kind === 'ingredient') {
      if (at === 'board') {
        setHint('');
        setPicks((cur) => addPick(cur, stepOf.get(p.option.id)!, p.option.id));
      } else if (!moved) say(dragHint(p.option, 'pizza'));
    } else if (p.kind === 'board') {
      if (at?.startsWith('oven-')) {
        const slot = Number(at.slice(5));
        if (inOven[slot]) return say('That oven is busy. Try another one!');
        if (!boardReady) return say('Every pizza needs sauce and cheese first!');
        setInOven((o) => o.map((x, k) => (k === slot ? { made, at: Date.now() } : x)));
        setPicks({});
        setHint('');
      } else if (at === 'trash') setPicks({});
      else if (!moved) say(boardReady ? 'Drag the pizza into an oven!' : 'Drag toppings onto the dough, then drag it into an oven.');
    } else {
      if (at?.startsWith('ticket-')) serve(p.slot, Number(at.slice(7)));
      else if (at === 'trash') setInOven((o) => o.map((x, k) => (k === p.slot ? null : x)));
      else if (!moved) say('Drag the pizza onto the ticket of the customer who ordered it!');
    }
  });

  // Who's in the shop: walking out, waiting at pickup, and the line.
  const people: { i: number; spot: Spot }[] = [];
  for (const i of leaving) people.push({ i, spot: 'exit' });
  for (const t of tickets) people.push({ i: t.i, spot: `w${t.slot}` as Spot });
  for (const [i, r] of Object.entries(reactions)) people.push({ i: Number(i), spot: `w${r.slot}` as Spot });
  for (let k = 0; k < LINE; k++) people.push({ i: front + k, spot: k as Spot });
  const spotOf = new Map(people.map((p) => [p.i, p.spot]));
  const waiting = new Set(tickets.map((t) => t.i));

  const dragging = drag?.payload.kind;
  return (
    <div ref={rootRef} className="kitchen kitchen--pizza kitchen--ovens">
      <div className="kscene">
        <ShopBackdrop game={game} doorOpen={doorOpen} />
        {[...spotOf].map(([i, spot]) => (
          <Customer key={i} speciesId={customerAt(i)?.id} colorId={colorOf(i)} spot={spot} say={reactions[i]} tag={waiting.has(i) ? `#${i + 1}` : undefined} />
        ))}
        <div className="kscene__counter" aria-hidden />
        <ShiftHud label={`${tickets.length} waiting`} right={right} earned={earned} timeLeft={timeLeft} />

        {/* The order rail: one ticket per customer waiting. Drop a pizza on a ticket to hand it over. */}
        <div className="krail">
          {[...tickets].sort((a, b) => a.i - b.i).map(({ i }) => (
            <div
              key={i}
              ref={zone(`ticket-${i}`)}
              className={`krail__ticket ${dragging === 'oven' ? 'is-target' : ''} ${drag?.over === `ticket-${i}` ? 'is-over' : ''}`}
            >
              <strong>
                #{i + 1} {customerAt(i)?.name}
              </strong>
              <OrderList steps={game.steps} order={kitchenOrder(game, seed, i)} options={options} size={15} />
            </div>
          ))}
          {tickets.length === 0 && <span className="krail__empty">Orders go here</span>}
        </div>

        {arrived && ordering && (
          <div className="kscene__bubble kscene__bubble--order" role="status">
            <strong>Can I get a pizza with:</strong>
            <span className="kscene__bubble-row">
              {kitchenOrder(game, seed, front)
                .flat()
                .map((id) => (
                  <span key={id} className="korder__item">
                    <OptionSwatch option={options.get(id)!} size={18} />
                    {options.get(id)!.name}
                  </span>
                ))}
            </span>
          </div>
        )}
        {arrived && !ordering && full && <div className="kscene__bubble kscene__bubble--order">I'll wait till you have a free hand!</div>}
        {!arrived && front === 0 && <div className="kscene__waiting">Your first customer is coming in...</div>}
      </div>

      <div className="kcounter kcounter--ovens">
        {(['left', 'right'] as const).map((side) => (
          <Trays
            key={side}
            side={side}
            steps={side === 'left' ? game.steps.slice(0, half) : game.steps.slice(half)}
            picks={picks}
            enabled={!ended.current}
            thing="pizza"
            liftedId={drag?.payload.kind === 'ingredient' ? drag.payload.option.id : undefined}
            source={(o) => source({ kind: 'ingredient', option: o })}
            onKeyAdd={(o) => setPicks((cur) => addPick(cur, stepOf.get(o.id)!, o.id))}
          />
        ))}

        <div className="kcounter__station">
          <div
            ref={zone('board')}
            className={`kcounter__board ${dragging === 'ingredient' ? 'is-target' : ''} ${drag?.over === 'board' && dragging === 'ingredient' ? 'is-over' : ''} ${dragging === 'board' ? 'is-lifted' : ''} ${boardReady ? 'is-ready' : ''}`}
            {...source({ kind: 'board' }, made.length > 0)}
          >
            <KitchenPicture look="pizza" picked={made.map((id) => options.get(id)!)} />
            <span className="kcounter__board-hint">{made.length === 0 ? 'Drag toppings here' : boardReady ? 'Drag me into an oven!' : 'Needs sauce and cheese'}</span>
          </div>
        </div>

        <div className="kovens">
          {inOven.map((p, slot) => {
            const state = p ? doneness(ovens, p, now) : null;
            const secs = p ? (now - p.at) / 1000 : 0;
            const fill = !p ? 0 : state === 'raw' ? secs / ovens.bakeSeconds : state === 'ready' ? 1 - (secs - ovens.bakeSeconds) / (ovens.burnSeconds - ovens.bakeSeconds) : 1;
            return (
              <div
                key={slot}
                ref={zone(`oven-${slot}`)}
                className={`koven ${state ? `koven--${state}` : 'koven--empty'} ${dragging === 'board' && !p ? 'is-target' : ''} ${drag?.over === `oven-${slot}` && dragging === 'board' ? 'is-over' : ''}`}
              >
                <div className="koven__mouth" {...(p ? source({ kind: 'oven', slot }) : {})}>
                  {p && !(dragging === 'oven' && drag?.payload.kind === 'oven' && drag.payload.slot === slot) && (
                    <div className={`kpizza kpizza--${state}`}>
                      <KitchenPicture look="pizza" picked={p.made.map((id) => options.get(id)!)} />
                    </div>
                  )}
                  {state === 'burnt' && <span className="koven__smoke" aria-hidden />}
                </div>
                <div className="koven__meter" aria-hidden>
                  <div className="koven__meter-fill" style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }} />
                </div>
                <span className="koven__label">{!p ? `Oven ${slot + 1}` : state === 'raw' ? 'Baking...' : state === 'ready' ? 'Ready!' : 'Burnt!'}</span>
              </div>
            );
          })}
          <div ref={zone('trash')} className={`ktrash ${dragging && dragging !== 'ingredient' ? 'is-target' : ''} ${drag?.over === 'trash' ? 'is-over' : ''}`}>
            <span className="ktrash__lid" aria-hidden />
            <span>Trash</span>
          </div>
          <div className="kovens__side">
            <p className="kcounter__hint" aria-live="polite">
              {hint}
            </p>
            <button className="btn btn--plain" onClick={end}>
              End shift
            </button>
          </div>
        </div>
      </div>

      {drag && drag.payload.kind === 'ingredient' && (
        <DragGhost x={drag.x} y={drag.y} over={drag.over === 'board'}>
          <OptionSwatch option={drag.payload.option} size={76} />
          <span>{drag.payload.option.name}</span>
        </DragGhost>
      )}
      {drag && drag.payload.kind !== 'ingredient' && (
        <DragGhost x={drag.x} y={drag.y} over={!!drag.over}>
          <div className={`kpizza kpizza--${drag.payload.kind === 'oven' ? doneness(ovens, inOven[drag.payload.slot]!, now) : 'raw'} kpizza--held`}>
            <KitchenPicture look="pizza" picked={(drag.payload.kind === 'oven' ? inOven[drag.payload.slot]!.made : made).map((id) => options.get(id)!)} />
          </div>
        </DragGhost>
      )}
    </div>
  );
}
