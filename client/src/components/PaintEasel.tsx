// The Park easel: get 2-4 painters together, paint the same prompt against the clock, then
// vote for a favorite that isn't yours. The server (services/painting.ts) runs the round.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { PaintRulesDTO, PaintStateDTO, PaintStroke } from '@kk/shared';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown } from '../lib/hooks.ts';
import type { PaintStudio } from '../lib/painting.ts';
import { TrophyIcon } from './Icons.tsx';
import { Coins, Loading } from './ui.tsx';

/** Smallest move (paint units) that adds a point to a stroke, so strokes stay small. */
const MIN_STEP = 2;

function paintStroke(ctx: CanvasRenderingContext2D, st: PaintStroke, rules: PaintRulesDTO) {
  const color = rules.palette[st.c] ?? '#000000';
  const width = rules.brushSizes[st.s] ?? 4;
  const p = st.p;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (p.length === 2) {
    ctx.arc(p[0]!, p[1]!, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.stroke();
}

function paintAll(canvas: HTMLCanvasElement | null, strokes: PaintStroke[], rules: PaintRulesDTO) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = rules.palette[0] ?? '#ffffff';
  ctx.fillRect(0, 0, rules.canvasWidth, rules.canvasHeight);
  for (const st of strokes) paintStroke(ctx, st, rules);
}

/** A finished painting, drawn from its strokes. */
function Painting({ strokes, rules, label }: { strokes: PaintStroke[]; rules: PaintRulesDTO; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => paintAll(ref.current, strokes, rules), [strokes, rules]);
  return <canvas ref={ref} className="easel__art" width={rules.canvasWidth} height={rules.canvasHeight} role="img" aria-label={label} />;
}

function Timer({ state }: { state: PaintStateDTO }) {
  const left = useCountdown(state.endsAt, state.serverNow);
  return <span className={`easel__timer ${left < 10_000 ? 'easel__timer--soon' : ''}`}>{formatCountdown(left)}</span>;
}

function Painters({ state, meId }: { state: PaintStateDTO; meId?: string }) {
  const readyWord = state.phase === 'painting' ? 'done' : state.phase === 'voting' ? 'voted' : '';
  return (
    <ul className="easel__players">
      {state.players.map((p) => (
        <li key={p.id} className={`easel__player ${p.ready ? 'easel__player--ready' : ''}`}>
          {p.displayName}
          {p.id === meId && ' (you)'}
          {p.host && state.phase === 'lobby' && <span className="easel__tag">host</span>}
          {p.ready && readyWord && <span className="easel__tag easel__tag--ok">{readyWord}</span>}
        </li>
      ))}
    </ul>
  );
}

export function PaintEasel({ studio, meId }: { studio: PaintStudio; meId?: string }) {
  const { rules, state, status } = studio;
  const [error, setError] = useState<string | null>(null);
  // A new phase: old messages no longer apply.
  const phaseKey = `${state?.roundId}:${state?.phase}`;
  useEffect(() => setError(null), [phaseKey]);

  if (!rules || !state) {
    return status === 'offline' ? <p className="muted">The easel is not connected right now.</p> : <Loading label="Setting up the easel..." />;
  }
  const run = async (p: Promise<string | null>) => setError(await p);

  return (
    <div className="easel">
      {state.prompt && (
        <div className="easel__prompt">
          <span>
            Paint: <strong>{state.prompt}</strong>
          </span>
          {state.endsAt && <Timer state={state} />}
        </div>
      )}
      {status !== 'live' && <p className="muted">Reconnecting to the easel...</p>}

      {state.phase === 'lobby' && <Lobby studio={studio} rules={rules} state={state} meId={meId} run={run} />}
      {state.phase === 'painting' &&
        (state.joined ? (
          <PaintBoard key={state.roundId} studio={studio} rules={rules} state={state} meId={meId} onError={setError} />
        ) : (
          <p className="easel__note">A round is going on! You can join the next one when it ends.</p>
        ))}
      {(state.phase === 'voting' || state.phase === 'results') && <Gallery studio={studio} rules={rules} state={state} run={run} />}

      {error && (
        <p className="easel__problem" role="alert">
          {error}
        </p>
      )}
      {state.phase !== 'lobby' && <Painters state={state} meId={meId} />}
    </div>
  );
}

interface PartProps {
  studio: PaintStudio;
  rules: PaintRulesDTO;
  state: PaintStateDTO;
  meId?: string;
  run: (p: Promise<string | null>) => Promise<void>;
}

function Lobby({ studio, rules, state, meId, run }: PartProps) {
  const host = state.players[0];
  const full = state.players.length >= rules.maxPlayers;
  const enough = state.players.length >= rules.minPlayers;
  return (
    <>
      <p>
        {rules.minPlayers}-{rules.maxPlayers} painters get the same idea to paint. You have {rules.paintSeconds} seconds, then
        everyone votes for their favorite (not their own!) in {rules.voteSeconds} seconds.
      </p>
      <p className="easel__rewards">
        Paint at least {rules.minStrokesForReward} strokes: <Coins amount={rules.coinsForPainting} size={16} />. Most votes:{' '}
        <Coins amount={rules.winnerBonus} size={16} /> more. Up to <Coins amount={rules.dailyCap} size={16} /> a day.
      </p>
      <h3 className="easel__sub">
        At the easel ({state.players.length}/{rules.maxPlayers})
      </h3>
      {state.players.length ? <Painters state={state} meId={meId} /> : <p className="muted">Nobody yet. Be the first!</p>}
      <div className="easel__actions">
        {!state.joined ? (
          <button className="btn btn--sun btn--big" disabled={full} onClick={() => run(studio.act('paint:join'))}>
            {full ? 'The easel is full' : 'Grab a brush'}
          </button>
        ) : (
          <>
            {host?.id === meId ? (
              <button className="btn btn--sun btn--big" disabled={!enough} onClick={() => run(studio.act('paint:start'))}>
                {enough ? 'Start painting!' : `Waiting for ${rules.minPlayers - state.players.length} more...`}
              </button>
            ) : (
              <span className="muted">Waiting for {host?.displayName ?? 'the host'} to start...</span>
            )}
            <button className="btn btn--plain" onClick={() => run(studio.act('paint:leave'))}>
              Step away
            </button>
          </>
        )}
      </div>
    </>
  );
}

function PaintBoard({
  studio,
  rules,
  state,
  meId,
  onError,
}: Omit<PartProps, 'run'> & { onError: (message: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Picks up what the server already has (after a reload), then keeps its own copy.
  const [strokes, setStrokes] = useState<PaintStroke[]>(() => state.myStrokes ?? []);
  const [color, setColor] = useState(1);
  const [size, setSize] = useState(1);
  const drawing = useRef<PaintStroke | null>(null);
  const done = !!state.players.find((p) => p.id === meId)?.ready;

  useEffect(() => paintAll(canvasRef.current, strokes, rules), [strokes, rules]);

  const at = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * rules.canvasWidth);
    const y = Math.round(((e.clientY - r.top) / r.height) * rules.canvasHeight);
    return [Math.min(rules.canvasWidth, Math.max(0, x)), Math.min(rules.canvasHeight, Math.max(0, y))] as const;
  };

  const commit = (st: PaintStroke) => {
    setStrokes((list) => [...list, st]);
    void studio.stroke(st).then((err) => {
      if (!err) return;
      onError(err);
      setStrokes((list) => list.filter((s) => s !== st));
    });
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (done || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    drawing.current = { c: color, s: size, p: [x, y] };
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) paintStroke(ctx, drawing.current, rules);
  };

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const st = drawing.current;
    if (!st) return;
    const [x, y] = at(e);
    const lx = st.p[st.p.length - 2]!;
    const ly = st.p[st.p.length - 1]!;
    if (Math.hypot(x - lx, y - ly) < MIN_STEP) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) paintStroke(ctx, { ...st, p: [lx, ly, x, y] }, rules);
    st.p.push(x, y);
    // Long strokes go to the server in pieces.
    if (st.p.length / 2 >= rules.maxPointsPerStroke) {
      commit(st);
      drawing.current = { c: st.c, s: st.s, p: [x, y] };
    }
  };

  const up = () => {
    const st = drawing.current;
    drawing.current = null;
    if (st) commit(st);
  };

  const undo = async () => {
    if (!strokes.length) return;
    setStrokes((list) => list.slice(0, -1));
    onError(await studio.act('paint:undo'));
  };
  const clear = async () => {
    setStrokes([]);
    onError(await studio.act('paint:clear'));
  };

  return (
    <div className="easel__board">
      <canvas
        ref={canvasRef}
        className={`easel__art easel__canvas ${done ? 'easel__canvas--done' : ''}`}
        width={rules.canvasWidth}
        height={rules.canvasHeight}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Your painting"
      />
      {done ? (
        <p className="easel__note">Nice work! Waiting for the others to finish...</p>
      ) : (
        <>
          <div className="easel__paints" role="radiogroup" aria-label="Paints">
            {rules.palette.map((hex, i) => (
              <button
                key={hex}
                role="radio"
                aria-checked={color === i}
                aria-label={i === 0 ? 'Eraser (canvas color)' : `Paint ${i}`}
                className={`easel__swatch ${color === i ? 'easel__swatch--on' : ''} ${i === 0 ? 'easel__swatch--eraser' : ''}`}
                style={{ background: hex }}
                onClick={() => setColor(i)}
              />
            ))}
          </div>
          <div className="easel__tools">
            <div className="easel__sizes" role="radiogroup" aria-label="Brush size">
              {rules.brushSizes.map((px, i) => (
                <button
                  key={px}
                  role="radio"
                  aria-checked={size === i}
                  aria-label={`Brush ${i + 1}`}
                  className={`easel__size ${size === i ? 'easel__size--on' : ''}`}
                  onClick={() => setSize(i)}
                >
                  <span style={{ width: Math.max(4, px * 0.9), height: Math.max(4, px * 0.9), background: rules.palette[color] }} />
                </button>
              ))}
            </div>
            <button className="btn btn--plain" onClick={undo} disabled={!strokes.length}>
              Undo
            </button>
            <button className="btn btn--plain" onClick={clear} disabled={!strokes.length}>
              Start over
            </button>
            <button className="btn btn--sun" onClick={async () => onError(await studio.act('paint:done'))} disabled={!strokes.length}>
              I'm done!
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Gallery({ studio, rules, state, run }: Omit<PartProps, 'meId'>) {
  const results = state.phase === 'results';
  const byId = new Map((studio.gallery?.roundId === state.roundId ? studio.gallery.paintings : []).map((p) => [p.id, p.strokes]));
  return (
    <>
      {results ? (
        <ResultLine state={state} />
      ) : (
        <p className="easel__note">
          {state.joined ? 'Tap your favorite painting to vote for it. (Not your own!)' : 'The painters are voting. Which one would you pick?'}
        </p>
      )}
      <div className="easel__gallery">
        {state.entries.map((e, i) => {
          const voted = state.myVote === e.id;
          const canVote = !results && state.joined && !e.mine;
          return (
            <figure key={e.id} className={`easel__entry ${voted ? 'easel__entry--voted' : ''} ${e.winner ? 'easel__entry--winner' : ''}`}>
              <button className="easel__pick" disabled={!canVote} onClick={() => run(studio.vote(e.id))} aria-pressed={voted}>
                <Painting strokes={byId.get(e.id) ?? []} rules={rules} label={results ? `Painting by ${e.artist}` : `Painting ${i + 1}`} />
              </button>
              <figcaption>
                {results ? (
                  <>
                    {e.winner && <TrophyIcon size={16} />} <strong>{e.artist}</strong> - {e.votes} {e.votes === 1 ? 'vote' : 'votes'}
                  </>
                ) : e.mine ? (
                  'Yours'
                ) : voted ? (
                  <strong>Your vote</strong>
                ) : (
                  `Painting ${i + 1}`
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </>
  );
}

function ResultLine({ state }: { state: PaintStateDTO }) {
  const winners = state.entries.filter((e) => e.winner).map((e) => e.artist);
  const reward = state.myReward;
  return (
    <div className="easel__result">
      <p className="easel__winner">
        {winners.length === 0
          ? (state.note ?? 'No winner this time.')
          : winners.length === 1
            ? `${winners[0]} wins!`
            : `It's a tie! ${winners.join(' and ')} share the win.`}
      </p>
      {state.joined &&
        (reward ? (
          <p>
            You earned <Coins amount={reward.earned} size={16} />
            {reward.capped && ' (that is all the easel pays today)'}.
          </p>
        ) : (
          <p className="muted">No coins this round. Paint a little more next time!</p>
        ))}
      <p className="muted">The easel is free again when the timer runs out.</p>
    </div>
  );
}
