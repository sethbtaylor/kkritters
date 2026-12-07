// A shift at a town shop, seen first-person from behind the counter. Customers come in through
// the door at the back and wait in line; the one at the counter says what they want, and you
// drag ingredients from the tubs on your counter onto what you're making. The orders come from
// the round's seed, and the server checks what you served when the shift ends.
//
// Shops with ovens (pizza) run the oven kitchen in PizzaShift.tsx; the rest (soda) serve one
// customer at a time at the counter here.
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
import { PizzaShift } from './PizzaShift.tsx';

interface Props {
  game: KitchenMinigame;
  seed: number;
  /** What each customer got, by customer number (null = nothing). */
  onEnd: (served: (string[] | null)[]) => void;
}

export function KitchenGame(props: Props) {
  return props.game.ovens ? <PizzaShift {...props} /> : <CounterShift {...props} />;
}

/** How long the "Yum!" or "Oops" stays up before that customer walks off. */
const REACT_MS = 1000;
/** Customers you can see: the one at the counter and the line behind them. */
const LINE = 3;

/** One customer at a time: make what they ask for and hand it over with the serve button. */
function CounterShift({ game, seed, onEnd }: Props) {
  const catalog = useCatalogLookup()!;
  const [index, setIndex] = useState(0);
  const [right, setRight] = useState(0);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [note, setNote] = useState<{ ok: boolean } | null>(null);
  const [leaving, setLeaving] = useState<number | null>(null);
  /** Which customer has made it to the counter (they only order once they're there). */
  const [arrivedFor, setArrivedFor] = useState(-1);
  const arrived = arrivedFor === index;
  const [doorOpen, setDoorOpen] = useState(true);
  const [hint, setHint] = useState('');
  // Everything served so far, including an order still showing its "Yum!".
  const servedRef = useRef<string[][]>([]);
  const ended = useRef(false);
  const later = useTimers();
  const rootRef = useScrollIntoView();

  const end = () => {
    if (ended.current) return;
    ended.current = true;
    onEnd(servedRef.current);
  };
  const { timeLeft } = useShiftClock(game.roundSeconds, end);

  // Each time the line moves up, someone new comes in the door and the next customer walks up
  // to the counter. They only say their order once they're there.
  useEffect(() => {
    setDoorOpen(true);
    const who = index;
    later(() => setArrivedFor(who), index === 0 ? WALK_MS + 150 : WALK_MS);
    later(() => setDoorOpen(false), WALK_MS + 400);
  }, [index]);

  const order = useMemo(() => kitchenOrder(game, seed, index), [game, seed, index]);
  const options = useMemo(() => new Map(game.steps.flatMap((s) => s.options.map((o) => [o.id, o] as const))), [game]);
  const stepOf = useMemo(() => new Map(game.steps.flatMap((s) => s.options.map((o) => [o.id, s] as const))), [game]);
  const species = catalog.species;
  const customerAt = (i: number) => species[kitchenCustomer(seed, i, species.length)];
  const made = game.steps.flatMap((s) => picks[s.id] ?? []);
  const ready = isComplete(game.steps, picks);
  const canWork = arrived && !note && !ended.current;
  const earned = Math.min(right * game.coinsPerOrder, game.maxCoinsPerRound);
  const thing = game.look === 'pizza' ? 'pizza' : 'cup';
  // Tubs on both sides of the board, like a real station: the first half of the steps on the left.
  const half = Math.ceil(game.steps.length / 2);

  const add = (o: Option) => {
    const step = stepOf.get(o.id);
    if (!step || !canWork) return;
    setHint('');
    setPicks((p) => addPick(p, step, o.id));
  };

  const { drag, zone, source } = useDrag<{ kind: 'ingredient'; option: Option }>((p, at, moved) => {
    if (at === 'board') add(p.option);
    else if (!moved) setHint(dragHint(p.option, thing));
  });

  const serve = () => {
    if (!ready || !canWork) return;
    const ok = sameOrder(order, made);
    servedRef.current = [...servedRef.current, made];
    setNote({ ok });
    if (ok) setRight((n) => n + 1);
    later(() => {
      setLeaving(index);
      setPicks({});
      setNote(null);
      setIndex((i) => i + 1);
    }, REACT_MS);
    later(() => setLeaving((l) => (l === index ? null : l)), REACT_MS + WALK_MS);
  };

  // Who's in the shop: the line (index .. index+2), plus whoever is walking out.
  const people: { i: number; spot: Spot }[] = [];
  if (leaving !== null) people.push({ i: leaving, spot: 'exit' });
  for (let k = 0; k < LINE; k++) people.push({ i: index + k, spot: k as Spot });
  const front = customerAt(index);

  return (
    <div ref={rootRef} className={`kitchen kitchen--${game.look}`}>
      <div className="kscene">
        <ShopBackdrop game={game} doorOpen={doorOpen} />
        {people.map(({ i, spot }) => (
          <Customer key={i} speciesId={customerAt(i)?.id} colorId={customerAt(i)?.colorIds?.[0] ?? catalog.colors[0]!.id} spot={spot} />
        ))}
        <div className="kscene__counter" aria-hidden />
        <ShiftHud label={`Customer ${index + 1}`} right={right} earned={earned} timeLeft={timeLeft} />

        {arrived && (
          <div className={`kscene__bubble ${note ? (note.ok ? 'is-right' : 'is-wrong') : ''}`} role="status">
            {note ? (
              <strong>{note.ok ? `Yum, thank you! +${game.coinsPerOrder}` : "Hmm... that's not what I ordered."}</strong>
            ) : (
              <>
                <strong>{front ? `Hi! I'm a ${front.name.toLowerCase()}. Can I get:` : 'Can I get:'}</strong>
                <OrderList steps={game.steps} order={order} options={options} />
              </>
            )}
          </div>
        )}
        {!arrived && <div className="kscene__waiting">{index === 0 ? 'Your first customer is coming in...' : 'Next!'}</div>}
      </div>

      <div className="kcounter">
        {(['left', 'right'] as const).map((side) => (
          <Trays
            key={side}
            side={side}
            steps={side === 'left' ? game.steps.slice(0, half) : game.steps.slice(half)}
            picks={picks}
            enabled={canWork}
            thing={thing}
            liftedId={drag?.payload.option.id}
            source={(o) => source({ kind: 'ingredient', option: o }, canWork)}
            onKeyAdd={add}
          />
        ))}

        <div className="kcounter__station">
          <div ref={zone('board')} className={`kcounter__board ${drag ? 'is-target' : ''} ${drag?.over === 'board' ? 'is-over' : ''} ${note ? 'is-served' : ''}`}>
            <KitchenPicture look={game.look} picked={made.map((id) => options.get(id)!)} />
            {made.length === 0 && canWork && <span className="kcounter__board-hint">Drag ingredients here</span>}
          </div>
          <div className="kcounter__actions">
            <button className="btn btn--sun btn--big" onClick={serve} disabled={!ready || !canWork}>
              {game.serveLabel}
            </button>
            <button className="btn btn--plain" onClick={() => setPicks({})} disabled={!canWork || made.length === 0}>
              Toss it, start over
            </button>
            <button className="btn btn--plain" onClick={end}>
              End shift
            </button>
            <p className="kcounter__hint" aria-live="polite">
              {hint}
            </p>
          </div>
        </div>
      </div>

      {drag && (
        <DragGhost x={drag.x} y={drag.y} over={drag.over === 'board'}>
          <OptionSwatch option={drag.payload.option} size={76} />
          <span>{drag.payload.option.name}</span>
        </DragGhost>
      )}
    </div>
  );
}
