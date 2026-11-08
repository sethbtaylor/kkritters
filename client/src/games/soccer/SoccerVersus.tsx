// A 2-player Pet Soccer match. The server runs it (server services/soccerSim.ts) and sends
// where everything is about 30 times a second; this page draws it a moment behind, sliding
// smoothly between the last two updates, and sends which way you're running and when you
// kick. Both players see themselves on the left in yellow, attacking the goal on the right:
// the second player's page draws the pitch flipped.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { SOCCER, SOCCER_GAME_ID, type PetDTO, type SoccerEndDTO, type SoccerStateDTO } from '@kk/shared';
import { useCatalogLookup, useSetCoins } from '../../api/hooks.ts';
import { assetUrl, useManifest } from '../../art/manifest.ts';
import { loadImage, loadPetImage } from '../../art/petImage.ts';
import { Coins } from '../../components/ui.tsx';
import { useLobbyChat } from '../../lib/chat.ts';
import { soccerLink, useSoccerLink, type SoccerFrame } from '../../lib/soccer.ts';
import { banner, BERRY, drawBall, drawRunner, drawYouArrow, setupCanvas, SUN } from './draw.ts';

const { W, H, PL, PR, PT, PB, CX, CY, BALL_R, PET_R } = SOCCER;
/** Draw this far behind the newest update, so there's always a next one to slide toward. */
const DELAY_MS = 70;
/** Send which way you're running at least this often, even if it didn't change. */
const RESEND_MS = 150;
const REACH = PET_R + BALL_R + 22;
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

interface Vec {
  x: number;
  y: number;
}

/** The match as it looked `at`, sliding between the two updates around it. */
function sample(frames: SoccerFrame[], at: number): SoccerStateDTO | null {
  if (!frames.length) return null;
  let i = frames.length - 1;
  while (i > 0 && frames[i]!.at > at) i--;
  const a = frames[i]!;
  const b = frames[i + 1];
  if (!b || a.state.phase !== b.state.phase) return (b ?? a).state;
  const k = clamp((at - a.at) / Math.max(1, b.at - a.at), 0, 1);
  const s = b.state;
  return {
    ...s,
    pets: s.pets.map((p, n) => [lerp(a.state.pets[n]![0], p[0], k), lerp(a.state.pets[n]![1], p[1], k), p[2], p[3], p[4]]),
    ball: [lerp(a.state.ball[0], s.ball[0], k), lerp(a.state.ball[1], s.ball[1], k), lerp(a.state.ball[2], s.ball[2], k), s.ball[3]],
  };
}

interface Props {
  matchId: string;
  pet: PetDTO | undefined;
  back: { to: string; label: string };
}

export function SoccerVersus({ matchId, pet, back }: Props) {
  useLobbyChat(true);
  const { match, end } = useSoccerLink();
  const [problem, setProblem] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const setCoins = useSetCoins();
  const navigate = useNavigate();
  const [hud, setHud] = useState({ me: 0, them: 0, seconds: 0 });
  const kickRef = useRef(() => {});
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Join (again after a reconnect: lib/soccer.ts does that). Leaving the page leaves the match;
  // the short wait lets React's development double-mount keep it.
  useEffect(() => {
    clearTimeout(leaveTimer.current);
    if (!pet) return;
    let alive = true;
    void soccerLink.join(matchId, pet.id).then((p) => alive && setProblem(p));
    return () => {
      alive = false;
      leaveTimer.current = setTimeout(() => soccerLink.leave(), 250);
    };
  }, [matchId, pet?.id]);

  useEffect(() => {
    if (end?.coins !== undefined) setCoins(end.coins);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end]);

  const seat = match?.seat ?? 0;
  const me = match?.players[seat];
  const them = match?.players[1 - seat];
  // Read through a ref so the drawing loop always sees the latest without restarting.
  const infoRef = useRef({ match, seat, end });
  infoRef.current = { match, seat, end };
  const looksKey = JSON.stringify([me?.pet, them?.pet]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !manifest || !catalog || !match) return;
    const { ctx, pitch } = setupCanvas(canvas);
    const flip = match.seat === 1;
    const fx = (x: number) => (flip ? W - x : x);

    const imgs: (HTMLImageElement | null)[] = [null, null];
    match.players.forEach((p, n) => {
      if (!p.pet) return;
      const color = catalog.color(p.pet.colorId) ?? catalog.colors[0]!;
      void loadPetImage(manifest, p.pet.speciesId, color).then((img) => (imgs[n] = img));
    });
    let ballImg: HTMLImageElement | null = null;
    const ballArt = manifest.games.soccer?.ball;
    if (ballArt) void loadImage(assetUrl(ballArt)).then((img) => (ballImg = img));

    const keys = new Set<string>();
    let moveTarget: Vec | null = null;
    let held = false;
    let downAt = 0;
    let downPos: Vec = { x: 0, y: 0 };
    let sent = { x: 0, y: 0, at: 0 };
    let myPos: Vec = { x: CX - 120, y: CY };
    let ballPos: Vec = { x: CX, y: CY };
    let lastPhase = '';
    let goFlash = 0;
    let t = 0;
    let last = performance.now();
    let shown = { me: -1, them: -1, seconds: -1 };

    const want = (): Vec => {
      const kx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
      const ky = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
      if (kx || ky) {
        moveTarget = null;
        const d = Math.hypot(kx, ky);
        return { x: kx / d, y: ky / d };
      }
      if (!moveTarget) return { x: 0, y: 0 };
      const dx = moveTarget.x - myPos.x;
      const dy = moveTarget.y - myPos.y;
      const d = Math.hypot(dx, dy);
      if (d < 6) {
        if (!held) moveTarget = null;
        return { x: 0, y: 0 };
      }
      const s = Math.min(1, d / 30);
      return { x: (dx / d) * s, y: (dy / d) * s };
    };

    let raf = 0;
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const { match: m, seat: mine, end: over } = infoRef.current;
      const s = sample(soccerLink.frames, now - DELAY_MS);

      // Steering, in the server's pitch (flipped back for the second player).
      const w = over ? { x: 0, y: 0 } : want();
      const wx = flip ? -w.x : w.x;
      if (Math.abs(wx - sent.x) > 0.05 || Math.abs(w.y - sent.y) > 0.05 || now - sent.at > RESEND_MS) {
        soccerLink.input(wx, w.y);
        sent = { x: wx, y: w.y, at: now };
      }

      ctx.drawImage(pitch, 0, 0, W, H);
      if (!s || !m) {
        banner(ctx, 'Getting ready...', CY, 56, '#fff');
        return;
      }
      if (s.phase === 'play' && lastPhase && lastPhase !== 'play') goFlash = 0.7;
      lastPhase = s.phase;
      goFlash = Math.max(0, goFlash - dt);

      const pets = s.pets.map(([x, y, facing, moving, kicking]) => ({
        x: fx(x),
        y,
        facing: flip ? -facing : facing,
        moving: !!moving,
        kicking: !!kicking,
      }));
      myPos = pets[mine]!;
      ballPos = { x: fx(s.ball[0]), y: s.ball[1] };
      const cheering = s.phase === 'goal' ? s.scorer : null;
      const ring = (n: number) => (n === mine ? SUN : BERRY);
      let myBob = 0;
      const things = [
        ...[0, 1].map((n) => ({
          y: pets[n]!.y,
          draw: () => {
            const bob = drawRunner(ctx, pets[n]!, imgs[n]!, ring(n), cheering === n, t);
            if (n === mine) myBob = bob;
          },
        })),
        ...[0, 1].map((n) => ({ y: pets[2 + n]!.y, draw: () => drawRunner(ctx, pets[2 + n]!, imgs[n]!, ring(n), cheering === n, t, 0.8) })),
        { y: ballPos.y + 1, draw: () => drawBall(ctx, { x: ballPos.x, y: ballPos.y, z: s.ball[2], spin: flip ? -s.ball[3] : s.ball[3] }, ballImg) },
      ].sort((a, b) => a.y - b.y);
      for (const thing of things) thing.draw();
      drawYouArrow(ctx, myPos.x, myPos.y, myBob);

      const other = m.players[1 - mine]!;
      const away = m.players.find((p) => !p.here);
      if (!m.started) {
        banner(ctx, `Waiting for ${other.displayName}...`, CY, 48, '#fff');
      } else if (away && !over) {
        banner(ctx, `${away.displayName} lost connection`, CY - 10, 44, '#fff');
        banner(ctx, `Waiting up to ${m.awaySeconds} seconds...`, CY + 40, 30, SUN);
      } else if (s.phase === 'countdown') {
        banner(ctx, String(Math.max(1, Math.ceil(s.pause))), CY - 10, 96, SUN);
        banner(ctx, 'Score in the goal on the right!', CY + 56, 34, '#fff');
      } else if (s.phase === 'goal') {
        const mineGoal = s.scorer === mine;
        banner(ctx, mineGoal ? 'GOAL!' : `${other.displayName} scores!`, CY, mineGoal ? 96 : 56, mineGoal ? SUN : BERRY);
      } else if (s.phase === 'over') {
        banner(ctx, 'Full time!', CY - 10, 84, SUN);
        banner(ctx, `${s.score[mine]} - ${s.score[1 - mine]}`, CY + 56, 48, '#fff');
      } else if (goFlash > 0) {
        banner(ctx, 'Go!', CY - 10, 96, SUN);
      }

      const seconds = Math.ceil(s.clock);
      if (seconds !== shown.seconds || s.score[mine] !== shown.me || s.score[1 - mine] !== shown.them) {
        shown = { me: s.score[mine]!, them: s.score[1 - mine]!, seconds };
        setHud(shown);
      }
    };

    const kick = (aim: Vec | null) => soccerLink.kick(aim ? { x: fx(aim.x), y: aim.y } : null);
    const toField = (e: PointerEvent): Vec => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    const toPitch = (p: Vec): Vec => ({ x: clamp(p.x, PL + 14, PR - 14), y: clamp(p.y, PT + 6, PB - 4) });
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      held = true;
      downAt = performance.now();
      downPos = toField(e);
      moveTarget = toPitch(downPos);
    };
    const onMove = (e: PointerEvent) => {
      if (held) moveTarget = toPitch(toField(e));
    };
    const onUp = (e: PointerEvent) => {
      if (!held) return;
      held = false;
      const p = toField(e);
      const tap = performance.now() - downAt < 250 && Math.hypot(p.x - downPos.x, p.y - downPos.y) < 30;
      if (tap && Math.hypot(ballPos.x - myPos.x, ballPos.y - myPos.y) < REACH + 30) kick(p);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) kick(null);
      } else if (MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        keys.add(e.code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => {
      keys.clear();
      held = false;
    };
    kickRef.current = () => kick(null);

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      soccerLink.input(0, 0);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // Restart only when the seat or the pets' looks change, not on every match update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!manifest, !!catalog, !!match, match?.seat, looksKey]);

  const playAgain = () => {
    soccerLink.leave();
    navigate(`/games/${SOCCER_GAME_ID}`);
  };

  if (!pet) return <p className="card">Adopt a pet first, then come back to play!</p>;
  if (problem) {
    return (
      <div className="card result">
        <p className="result__earned">{problem}</p>
        <div className="result__actions">
          <button className="btn btn--sun btn--big" onClick={playAgain}>
            Back to soccer
          </button>
        </div>
      </div>
    );
  }

  const clock = `${Math.floor(hud.seconds / 60)}:${String(hud.seconds % 60).padStart(2, '0')}`;
  return (
    <div className="arcade soccer">
      <div className="arcade__hud">
        <span className="hud-pill hud-pill--sun soccer__team">
          {pet.name} <strong>{hud.me}</strong>
        </span>
        <span className="hud-pill soccer__clock">{clock}</span>
        <span className="hud-pill hud-pill--berry soccer__team">
          {them?.displayName ?? '...'} <strong>{hud.them}</strong>
        </span>
      </div>
      <div className="arcade__stage arcade__stage--pitch">
        <canvas ref={canvasRef} className="arcade__canvas arcade__canvas--pitch" />
      </div>
      {end ? (
        <MatchResult end={end} them={them?.displayName ?? 'The other player'} onAgain={playAgain} back={back} />
      ) : (
        <>
          <button
            type="button"
            className="btn btn--sun btn--big soccer__kick"
            onPointerDown={(e) => {
              e.preventDefault();
              kickRef.current();
            }}
          >
            Kick!
          </button>
          <button
            type="button"
            className="btn btn--plain btn--small"
            onClick={() => {
              if (!match?.started || window.confirm(`Leave the match? ${them?.displayName ?? 'The other player'} wins if you go.`)) {
                soccerLink.leave();
                navigate(back.to);
              }
            }}
          >
            Leave match
          </button>
        </>
      )}
    </div>
  );
}

function MatchResult({ end, them, onAgain, back }: { end: SoccerEndDTO; them: string; onAgain: () => void; back: Props['back'] }) {
  const currency = useCatalogLookup()?.game.currency.plural ?? 'coins';
  const verdict =
    end.reason === 'cancelled'
      ? `${them} didn't make it, so the match was called off.`
      : end.reason === 'left'
        ? `${them} left the match, so you win!`
        : end.scored > end.conceded
          ? 'You won!'
          : end.scored === end.conceded
            ? "It's a draw!"
            : `${them} won this time`;
  return (
    <div className="card result">
      <p className="result__label">{verdict}</p>
      {end.reason !== 'cancelled' && (
        <p className="result__score">
          {end.scored} - {end.conceded}
        </p>
      )}
      {end.earned !== null && (
        <p className="result__earned">
          {end.earned > 0 ? (
            <>
              You earned <Coins amount={end.earned} size={26} />
            </>
          ) : (
            `No ${currency} this time.`
          )}
        </p>
      )}
      {end.capped && <p className="muted">You've reached today's limit for soccer. Come back tomorrow for more!</p>}
      {end.dailyCap !== undefined && end.earnedToday !== undefined && (
        <div className="game-card__meter">
          <div className="meter">
            <div className="meter__fill" style={{ width: `${Math.min(100, (end.earnedToday / Math.max(1, end.dailyCap)) * 100)}%` }} />
          </div>
          <span>
            {end.earnedToday} of {end.dailyCap} today
          </span>
        </div>
      )}
      <div className="result__actions">
        <button className="btn btn--sun btn--big" onClick={onAgain}>
          Play again
        </button>
        <Link to={back.to} className="btn btn--plain">
          {back.label}
        </Link>
      </div>
    </div>
  );
}
