// A shift at a town shop (Pizza Shift, Soda Shift): customers come up one at a time with a
// ticket, you pick what's on it and serve. The orders come from the round's seed, and the
// server checks what you served against the same orders when the shift ends.
import { useEffect, useMemo, useRef, useState } from 'react';
import { kitchenCustomer, kitchenOrder, sameOrder, type KitchenMinigame } from '@kk/shared';
import { useCatalogLookup } from '../../api/hooks.ts';
import { PetAvatar } from '../../art/PetAvatar.tsx';
import { Coins } from '../../components/ui.tsx';
import { KitchenPicture, OptionSwatch } from './draw.tsx';

interface Props {
  game: KitchenMinigame;
  seed: number;
  onEnd: (served: string[][]) => void;
}

/** How long the "Yum!" or "Oops" note stays up before the next customer steps up. */
const NEXT_MS = 900;

export function KitchenGame({ game, seed, onEnd }: Props) {
  const catalog = useCatalogLookup()!;
  const [served, setServed] = useState<string[][]>([]);
  const [right, setRight] = useState(0);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [note, setNote] = useState<{ ok: boolean } | null>(null);
  const [timeLeft, setTimeLeft] = useState(game.roundSeconds);
  // Everything served so far, including an order still showing its "Yum!" note.
  const servedRef = useRef<string[][]>([]);
  const ended = useRef(false);

  const end = () => {
    if (ended.current) return;
    ended.current = true;
    onEnd(servedRef.current);
  };

  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      const left = Math.max(0, game.roundSeconds - (Date.now() - started) / 1000);
      setTimeLeft(left);
      if (left <= 0) {
        clearInterval(id);
        end();
      }
    }, 200);
    return () => clearInterval(id);
  }, []);

  const index = served.length;
  const order = useMemo(() => kitchenOrder(game, seed, index), [game, seed, index]);
  const options = useMemo(() => new Map(game.steps.flatMap((s) => s.options.map((o) => [o.id, o] as const))), [game]);
  const customers = catalog.species;
  const customer = customers[kitchenCustomer(seed, index, customers.length)];
  const made = game.steps.flatMap((s) => picks[s.id] ?? []);
  const ready = game.steps.every((s) => s.pick === 'many' || (picks[s.id]?.length ?? 0) === 1);
  const earned = Math.min(right * game.coinsPerOrder, game.maxCoinsPerRound);

  const toggle = (stepId: string, optionId: string) => {
    if (note) return;
    const step = game.steps.find((s) => s.id === stepId)!;
    setPicks((p) => {
      const now = p[stepId] ?? [];
      if (step.pick === 'one') return { ...p, [stepId]: [optionId] };
      if (now.includes(optionId)) return { ...p, [stepId]: now.filter((id) => id !== optionId) };
      if (now.length >= step.max) return { ...p, [stepId]: [...now.slice(1), optionId] };
      return { ...p, [stepId]: [...now, optionId] };
    });
  };

  const serve = () => {
    if (!ready || note || ended.current) return;
    const ok = sameOrder(order, made);
    servedRef.current = [...servedRef.current, made];
    setNote({ ok });
    if (ok) setRight((n) => n + 1);
    setTimeout(() => {
      setServed(servedRef.current);
      setPicks({});
      setNote(null);
    }, NEXT_MS);
  };

  return (
    <div className={`kitchen kitchen--${game.look} card`}>
      <div className="trivia__top">
        <span className="hud-pill">Customer {index + 1}</span>
        <span className="hud-pill hud-pill--mint">{right} happy</span>
        <span className="hud-pill hud-pill--sun">
          <Coins amount={earned} size={16} />
        </span>
        <span className={`hud-pill ${timeLeft < 10 ? 'hud-pill--hurry' : ''}`}>{Math.ceil(timeLeft)}s</span>
      </div>
      <div className="trivia__timer" aria-hidden>
        <div className="trivia__timer-fill" style={{ width: `${(timeLeft / game.roundSeconds) * 100}%` }} />
      </div>

      <div className="kitchen__counter">
        <div className="kitchen__customer" key={index}>
          {customer && <PetAvatar speciesId={customer.id} colorId={customer.colorIds?.[0] ?? catalog.colors[0]!.id} pose="idle" size={110} />}
          <div className="kitchen__ticket">
            <strong>{customer ? `${customer.name} would like:` : 'Order:'}</strong>
            <ul>
              {game.steps.map((step, k) => (
                <li key={step.id}>
                  <span className="kitchen__ticket-label">{step.label}</span>
                  {order[k]!.length === 0 ? (
                    <span className="muted">none</span>
                  ) : (
                    order[k]!.map((id) => (
                      <span key={id} className="kitchen__ticket-item">
                        <OptionSwatch option={options.get(id)!} size={22} />
                        {options.get(id)!.name}
                      </span>
                    ))
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className={`kitchen__work ${note ? (note.ok ? 'is-right' : 'is-wrong') : ''}`}>
          <KitchenPicture look={game.look} picked={made.map((id) => options.get(id)!)} />
          {note && <p className="kitchen__note">{note.ok ? `Yum! +${game.coinsPerOrder}` : "Oops, that's not what they asked for."}</p>}
        </div>
      </div>

      <div className="kitchen__steps">
        {game.steps.map((step) => (
          <div key={step.id} className="kitchen__step">
            <span className="kitchen__step-label">
              {step.label}
              {step.pick === 'many' && <small> (up to {step.max})</small>}
            </span>
            <div className="kitchen__options">
              {step.options.map((o) => {
                const on = picks[step.id]?.includes(o.id) ?? false;
                return (
                  <button key={o.id} type="button" className={`kitchen__option ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(step.id, o.id)}>
                    <OptionSwatch option={o} />
                    {o.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="kitchen__actions">
        <button className="btn btn--sun btn--big" onClick={serve} disabled={!ready || !!note}>
          {game.serveLabel}
        </button>
        <button className="btn btn--plain" onClick={() => setPicks({})} disabled={!!note || made.length === 0}>
          Start over
        </button>
        <button className="btn btn--plain" onClick={end}>
          End shift
        </button>
      </div>
    </div>
  );
}
