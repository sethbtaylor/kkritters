// One game in the town's Arcade: shown when you walk up to its cabinet.
import { Link } from 'react-router';
import type { Minigame } from '@kk/shared';
import { useCatalogLookup, useGamesProgress, useWheel } from '../api/hooks.ts';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown } from '../lib/hooks.ts';
import { Coins, ErrorBox, Loading } from './ui.tsx';

/** `gameId` is a minigames.json id, or 'wheel' for the Daily Spin. */
export function GameCard({ gameId }: { gameId: string }) {
  const catalog = useCatalogLookup();
  const progress = useGamesProgress();
  if (!catalog) return <Loading />;
  if (gameId === 'wheel') return <WheelCard currency={catalog.game.currency.plural} />;

  const game = catalog.minigames.find((g) => g.id === gameId);
  if (!game) return <p className="muted">This machine is out of order.</p>;
  if (progress.isLoading) return <Loading />;
  if (progress.error) return <ErrorBox error={progress.error} />;
  const earned = progress.data?.games.find((g) => g.id === game.id)?.earnedToday ?? 0;
  const capped = earned >= game.dailyCap;
  return (
    <article className={`game-card game-card--${game.kind}`}>
      <GameBadge game={game} />
      <p className="game-card__desc">{game.description}</p>
      <div className="game-card__meter">
        <div className="meter">
          <div className="meter__fill" style={{ width: `${Math.min(100, (earned / Math.max(1, game.dailyCap)) * 100)}%` }} />
        </div>
        <span>
          <Coins amount={earned} size={16} /> of {game.dailyCap} today
        </span>
      </div>
      <Link to={`/games/${game.id}`} className={`btn ${capped ? 'btn--plain' : 'btn--sun'} btn--big`}>
        {game.kind === 'kitchen' ? (capped ? 'Work for fun' : 'Start a shift') : capped ? 'Play for fun' : 'Play'}
      </Link>
    </article>
  );
}

function WheelCard({ currency }: { currency: string }) {
  const { data: wheel } = useWheel();
  const { data: manifest } = useManifest();
  const wait = useCountdown(wheel?.nextSpinAt ?? null, wheel?.asOf ?? '');
  const badge = manifest?.ui['wheel-badge']?.src;
  return (
    <article className="game-card game-card--wheel">
      <div className="game-card__badge" aria-hidden>
        {badge ? <img src={assetUrl(badge)} alt="" /> : <span>?</span>}
      </div>
      <p className="game-card__desc">One free spin a day for {currency} or a surprise for your pet.</p>
      <p className="game-card__status">{!wheel ? '' : wait > 0 ? `Next spin in ${formatCountdown(wait)}` : 'Your spin is ready!'}</p>
      <Link to="/games/wheel" className={`btn ${wait > 0 ? 'btn--plain' : 'btn--sun'} btn--big`}>
        {wait > 0 ? 'Take a look' : 'Spin'}
      </Link>
    </article>
  );
}

function GameBadge({ game }: { game: Minigame }) {
  const { data: manifest } = useManifest();
  const src =
    game.kind === 'match3'
      ? manifest?.games.match3?.tiles[0]
      : game.kind === 'runner'
        ? manifest?.games.runner?.coin
        : game.kind === 'soccer'
          ? manifest?.games.soccer?.ball
          : game.kind === 'kitchen'
            ? manifest?.ui[game.art]?.src
            : undefined;
  return (
    <div className="game-card__badge" aria-hidden>
      {src ? <img src={assetUrl(src)} alt="" /> : <span>?</span>}
    </div>
  );
}
