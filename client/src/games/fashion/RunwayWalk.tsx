// Walking the runway, the proper way: one step per beat, left foot then right, a pose at the
// front, a turn, and back again. A lane of moves slides toward the line; press each one as it
// gets there (← → for your feet, Space to pose, ↓ to turn). The taps go to the server, which
// scores them itself; the "Perfect!" pop-ups here are just to help you keep time.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FashionOutfit, FashionRulesDTO, RunwayMove, RunwayTap } from '@kk/shared';
import { PetAvatar } from '../../art/PetAvatar.tsx';

const KEYS: Record<string, RunwayMove> = { ArrowLeft: 'L', ArrowRight: 'R', Space: 'P', ArrowDown: 'T' };
const LABEL: Record<RunwayMove, string> = { L: '←', R: '→', P: '★', T: '↺' };
const NAME: Record<RunwayMove, string> = { L: 'Left foot', R: 'Right foot', P: 'Pose!', T: 'Turn' };
/** Pixels between two beats in the move lane. */
const LANE_GAP = 84;

interface Props {
  rules: FashionRulesDTO;
  look: { speciesId: string; colorId: string; outfit: FashionOutfit };
  onDone: (taps: RunwayTap[]) => void;
}

interface Pop {
  id: number;
  text: string;
  kind: 'perfect' | 'good' | 'oops';
}

export function RunwayWalk({ rules, look, onDone }: Props) {
  const beatMs = 60_000 / rules.bpm;
  const [started, setStarted] = useState(false);
  const [beat, setBeat] = useState(-1); // beats since you started (fractional)
  const [pops, setPops] = useState<Pop[]>([]);
  const [tally, setTally] = useState({ perfect: 0, good: 0, oops: 0 });
  const t0 = useRef(0);
  const taps = useRef<RunwayTap[]>([]);
  const hit = useRef(new Set<number>());
  const done = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const popId = useRef(0);
  const total = rules.leadBeats + rules.steps.length;

  const pop = (text: string, kind: Pop['kind']) => {
    const id = ++popId.current;
    setPops((p) => [...p.slice(-3), { id, text, kind }]);
    setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 700);
    setTally((t) => ({ ...t, [kind]: t[kind] + 1 }));
  };

  const press = useCallback(
    (k: RunwayMove) => {
      if (!started || done.current) return;
      const t = performance.now() - t0.current;
      taps.current.push({ k, t: Math.round(t) });
      // Which beat was that closest to?
      const i = Math.round(t / beatMs) - rules.leadBeats;
      const off = Math.abs(t - (rules.leadBeats + i) * beatMs);
      if (i < 0 || i >= rules.steps.length || off > rules.goodMs || hit.current.has(i)) return pop('Oops!', 'oops');
      hit.current.add(i);
      if (rules.steps[i] !== k) return pop(`Wrong move!`, 'oops');
      pop(off <= rules.perfectMs ? 'Perfect!' : 'Good!', off <= rules.perfectMs ? 'perfect' : 'good');
    },
    [started, beatMs, rules],
  );

  const start = () => {
    // A soft tick on every beat helps you keep time (the count-in ticks are higher).
    try {
      const ctx = new AudioContext();
      audio.current = ctx;
      const at = ctx.currentTime + 0.05;
      for (let i = 0; i < total; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = i < rules.leadBeats ? 880 : rules.steps[i - rules.leadBeats] === 'P' ? 1320 : 660;
        const when = at + (i * beatMs) / 1000;
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(0.18, when + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);
        osc.connect(gain).connect(ctx.destination);
        osc.start(when);
        osc.stop(when + 0.1);
      }
      t0.current = performance.now() + 50;
    } catch {
      t0.current = performance.now();
    }
    setStarted(true);
  };

  useEffect(() => {
    if (!started) return;
    let raf = 0;
    const step = () => {
      const t = performance.now() - t0.current;
      setBeat(t / beatMs);
      if (t > total * beatMs + rules.goodMs + 250) {
        if (!done.current) {
          done.current = true;
          onDone(taps.current);
        }
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [started, beatMs, total, rules.goodMs, onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = KEYS[e.code];
      if (!k) return;
      e.preventDefault();
      if (!e.repeat) press(k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  useEffect(() => () => void audio.current?.close().catch(() => {}), []);

  // Where the model is: walking toward the audience, posing and turning at the front, then back.
  const walk = beat - rules.leadBeats;
  const poseAt = rules.steps.indexOf('P');
  const turnAt = rules.steps.indexOf('T');
  const upBeats = poseAt > 0 ? poseAt : rules.steps.length;
  const backFrom = Math.max(poseAt, turnAt) + 1;
  const backBeats = Math.max(1, rules.steps.length - backFrom);
  let near: number;
  if (walk <= 0) near = 0;
  else if (walk < upBeats) near = walk / upBeats;
  else if (walk < backFrom) near = 1;
  else near = Math.max(0, 1 - (walk - backFrom) / backBeats);
  const turned = turnAt >= 0 && walk >= turnAt + 0.3;
  const posing = poseAt >= 0 && walk >= poseAt - 0.2 && walk < poseAt + 0.9;
  const sway = Math.sin(Math.max(0, walk) * Math.PI) * (walk > 0 && walk < rules.steps.length && !posing ? 5 : 0);
  const size = 90 + near * 110;
  const countIn = started && beat < rules.leadBeats ? Math.max(1, Math.ceil(rules.leadBeats - beat)) : null;

  return (
    <div className="runway-game">
      <div className="runway">
        <div className="runway__lights" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className={Math.floor(beat) % 2 === i % 2 ? 'is-on' : ''} />
          ))}
        </div>
        <div className="runway__floor" aria-hidden="true" />
        <div className="runway__crowd runway__crowd--left" aria-hidden="true" />
        <div className="runway__crowd runway__crowd--right" aria-hidden="true" />
        <div
          className={`runway__model ${posing ? 'is-posing' : ''}`}
          style={{ bottom: `${8 + (1 - near) * 62}%`, transform: `translateX(-50%) rotate(${sway}deg) scaleX(${turned ? -1 : 1})` }}
        >
          <PetAvatar speciesId={look.speciesId} colorId={look.colorId} outfit={look.outfit} pose={posing ? 'hop' : walk > 0 && walk < rules.steps.length ? 'walk' : 'idle'} size={size} />
        </div>
        {countIn !== null && <div className="runway__count">{countIn}</div>}
        <div className="runway__pops" aria-live="polite">
          {pops.map((p) => (
            <span key={p.id} className={`runway__pop runway__pop--${p.kind}`}>
              {p.text}
            </span>
          ))}
        </div>
        {!started && (
          <div className="runway__start">
            <p>
              Walk to the beat! Press <b>←</b> and <b>→</b> for each step, <b>Space</b> to pose at the front, then <b>↓</b> to turn and walk back.
            </p>
            <button className="btn btn--sun btn--big" onClick={start}>
              Start walking!
            </button>
          </div>
        )}
      </div>

      <div className="runway-lane" aria-hidden="true">
        <span className="runway-lane__line" />
        {rules.steps.map((m, i) => {
          const x = (rules.leadBeats + i - Math.max(0, beat)) * LANE_GAP;
          if (x < -LANE_GAP || x > LANE_GAP * 7) return null;
          return (
            <span key={i} className={`runway-lane__move runway-lane__move--${m} ${hit.current.has(i) ? 'is-hit' : ''}`} style={{ transform: `translateX(${x}px)` }}>
              {LABEL[m]}
            </span>
          );
        })}
      </div>

      <div className="runway-pad">
        {(['L', 'R', 'P', 'T'] as RunwayMove[]).map((m) => (
          <button key={m} type="button" className={`runway-pad__btn runway-pad__btn--${m}`} onPointerDown={() => press(m)} disabled={!started}>
            <span>{LABEL[m]}</span>
            <small>{NAME[m]}</small>
          </button>
        ))}
      </div>
      <p className="muted runway-tally">
        Perfect {tally.perfect} · Good {tally.good} · Oops {tally.oops}
      </p>
    </div>
  );
}
