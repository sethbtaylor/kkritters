import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { FinishGameResponse, Minigame, StartGameResponse } from '@kk/shared';
import { ApiError } from '../api/client.ts';
import { gamesApi, useCatalogLookup, useFinishGame, usePets } from '../api/hooks.ts';
import { BackIcon } from '../components/Icons.tsx';
import { useToast } from '../components/Toast.tsx';
import { Coins, Loading } from '../components/ui.tsx';
import { KitchenGame } from '../games/kitchen/KitchenGame.tsx';
import { MatchGame } from '../games/match3/MatchGame.tsx';
import { RunnerGame } from '../games/runner/RunnerGame.tsx';
import { SnowGame } from '../games/snow/SnowGame.tsx';
import { SurfGame } from '../games/surf/SurfGame.tsx';
import { SoccerGame } from '../games/soccer/SoccerGame.tsx';
import { SoccerLobby } from '../games/soccer/SoccerLobby.tsx';
import { SoccerVersus } from '../games/soccer/SoccerVersus.tsx';
import { TriviaGame } from '../games/trivia/TriviaGame.tsx';
import { townMemory } from '../town/memory.ts';
import { placeById } from '../town/places.ts';

interface MatchScore {
  scored: number;
  conceded: number;
}
type Phase =
  | { kind: 'ready' }
  | { kind: 'playing'; round: StartGameResponse; key: number }
  | { kind: 'done'; result: FinishGameResponse | null; note?: string; match?: MatchScore };

export function GamePlayPage() {
  const { gameId = '' } = useParams();
  const catalog = useCatalogLookup();
  if (!catalog) return <Loading />;
  const game = catalog.minigame(gameId);
  if (!game) {
    return (
      <div className="card empty empty--big">
        <h2>That game doesn't exist.</h2>
        <Link to="/town/arcade" className="btn btn--sun">
          Back to the Arcade
        </Link>
      </div>
    );
  }
  return <GameRunner key={game.id} game={game} />;
}

function GameRunner({ game }: { game: Minigame }) {
  const catalog = useCatalogLookup()!;
  const { data: pets } = usePets();
  const finish = useFinishGame(game.id);
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>({ kind: 'ready' });
  const [starting, setStarting] = useState(false);
  // Back to where you came from (the Park's soccer gate, or the Arcade), and play as the pet you were out with.
  const back = backTo(catalog.minigames);
  const pet = pets?.find((p) => p.id === townMemory.petId) ?? pets?.[0];
  // A 2-player soccer match (made from a challenge, or two players waiting at the gate).
  const matchId = useSearchParams()[0].get('match');
  // A match that started mid-game replaces that game; afterwards you're back at the start card.
  useEffect(() => {
    if (matchId) setPhase({ kind: 'ready' });
  }, [matchId]);

  const start = async () => {
    setStarting(true);
    try {
      const round = await gamesApi.start(game.id);
      setPhase({ kind: 'playing', round, key: Date.now() });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const end = (round: StartGameResponse, score?: number, conceded?: number, served?: (string[] | null)[]) => {
    const match = score !== undefined && conceded !== undefined ? { scored: score, conceded } : undefined;
    finish.mutate(
      { sessionId: round.sessionId, score, conceded, served },
      {
        onSuccess: (result) => setPhase({ kind: 'done', result, match }),
        onError: (err) => {
          // A round that was too short or too odd just doesn't pay; it isn't a scary error.
          const note = err instanceof ApiError && err.status === 400 ? err.message : undefined;
          if (!note) toast(err.message, 'error');
          setPhase({ kind: 'done', result: null, note, match });
        },
      },
    );
  };

  return (
    <div className="game-page">
      <Link to={back.to} className="back-link">
        <BackIcon size={18} /> {back.label}
      </Link>
      <h1 className="game-page__title">{game.name}</h1>

      {game.kind === 'soccer' && matchId ? (
        <SoccerVersus key={matchId} matchId={matchId} pet={pets ? pet : undefined} back={back} />
      ) : (
        phase.kind === 'ready' && (
          <div className="card game-intro">
            <p>{game.description}</p>
            <button className="btn btn--sun btn--big" onClick={start} disabled={starting}>
              {starting ? 'Getting ready...' : game.kind === 'soccer' ? 'Play the computer' : game.kind === 'kitchen' ? 'Start my shift' : 'Start!'}
            </button>
            {game.kind === 'soccer' && <SoccerLobby />}
          </div>
        )
      )}

      {phase.kind === 'playing' && game.kind === 'match3' && (
        <MatchGame key={phase.key} seed={phase.round.seed} seconds={game.roundSeconds ?? 60} onEnd={(score) => end(phase.round, score)} />
      )}
      {phase.kind === 'playing' && game.kind === 'runner' && (
        <RunnerGame key={phase.key} pet={pet} onEnd={(score) => end(phase.round, score)} />
      )}
      {phase.kind === 'playing' && game.kind === 'surf' && (
        <SurfGame key={phase.key} pet={pet} onEnd={(score) => end(phase.round, score)} />
      )}
      {phase.kind === 'playing' && game.kind === 'snow' && (
        <SnowGame key={phase.key} pet={pet} onEnd={(score) => end(phase.round, score)} />
      )}
      {phase.kind === 'playing' && game.kind === 'soccer' && !matchId && (
        <SoccerGame
          key={phase.key}
          seed={phase.round.seed}
          pet={pet}
          matchSeconds={game.matchSeconds}
          onEnd={(scored, conceded) => end(phase.round, scored, conceded)}
        />
      )}
      {phase.kind === 'playing' && game.kind === 'kitchen' && (
        <KitchenGame key={phase.key} game={game} seed={phase.round.seed} onEnd={(served) => end(phase.round, undefined, undefined, served)} />
      )}
      {phase.kind === 'playing' && game.kind === 'trivia' && phase.round.questions && (
        <TriviaGame
          key={phase.key}
          gameId={game.id}
          sessionId={phase.round.sessionId}
          questions={phase.round.questions}
          secondsPerQuestion={game.secondsPerQuestion}
          onEnd={() => end(phase.round)}
        />
      )}
      {finish.isPending && <Loading label="Counting your points..." />}

      {phase.kind === 'done' && !matchId && (
        <div className="card result">
          {phase.result ? (
            <>
              {phase.match ? (
                <>
                  <p className="result__label">{matchVerdict(phase.match)}</p>
                  <p className="result__score">
                    {phase.match.scored} - {phase.match.conceded}
                  </p>
                </>
              ) : (
                <>
                  <p className="result__label">
                    {game.kind === 'trivia' ? 'Correct answers' : game.kind === 'kitchen' ? 'Happy customers' : 'Your score'}
                  </p>
                  <p className="result__score">{phase.result.score.toLocaleString()}</p>
                </>
              )}
              <p className="result__earned">
                {phase.result.earned > 0 ? (
                  <>
                    You earned <Coins amount={phase.result.earned} size={26} />
                  </>
                ) : (
                  `No ${catalog.game.currency.plural} this time.`
                )}
              </p>
              {phase.result.capped && (
                <p className="muted">You've reached today's limit for this game. Come back tomorrow for more!</p>
              )}
              <div className="game-card__meter">
                <div className="meter">
                  <div
                    className="meter__fill"
                    style={{ width: `${Math.min(100, (phase.result.earnedToday / Math.max(1, phase.result.dailyCap)) * 100)}%` }}
                  />
                </div>
                <span>
                  {phase.result.earnedToday} of {phase.result.dailyCap} today
                </span>
              </div>
            </>
          ) : (
            <p className="result__earned">{phase.note ?? 'That round did not count.'}</p>
          )}
          <div className="result__actions">
            <button className="btn btn--sun btn--big" onClick={start} disabled={starting}>
              {game.kind === 'kitchen' ? 'Work another shift' : 'Play again'}
            </button>
            <Link to={back.to} className="btn btn--plain">
              {back.label}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function matchVerdict({ scored, conceded }: MatchScore) {
  if (scored > conceded) return 'You won!';
  if (scored === conceded) return "It's a draw!";
  return 'The computer won this time';
}

function backTo(games: { id: string; name: string }[]) {
  const place = townMemory.lastPlaceId ? placeById(townMemory.lastPlaceId, 0, games) : undefined;
  if (!place) return townMemory.world ? { to: '/world', label: 'Back outside' } : { to: '/town/arcade', label: 'Back to the Arcade' };
  return { to: `/town/${place.id}`, label: `Back to ${place.name.replace(/^The /, 'the ')}` };
}
