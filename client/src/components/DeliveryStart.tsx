// Pizza Delivery plays out on the real town map, not a page of its own: this panel (shown in the
// Pizza shop's bike fixture) starts a round on the server, then sends you out the door to ride it.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { gamesApi, useCatalogLookup, useGamesProgress } from '../api/hooks.ts';
import { outsidePath, townMemory } from '../town/memory.ts';
import { useToast } from './Toast.tsx';
import { Coins, Loading } from './ui.tsx';

export function DeliveryStart() {
  const catalog = useCatalogLookup();
  const progress = useGamesProgress();
  const navigate = useNavigate();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  if (!catalog) return <Loading />;
  const game = catalog.minigame('pizza_delivery');
  if (!game) return <p className="muted">This bike needs a tune-up.</p>;
  const earned = progress.data?.games.find((g) => g.id === game.id)?.earnedToday ?? 0;

  const start = async () => {
    setStarting(true);
    try {
      const round = await gamesApi.start('pizza_delivery');
      townMemory.pendingDelivery = { sessionId: round.sessionId };
      navigate(outsidePath());
    } catch (err) {
      toast((err as Error).message, 'error');
      setStarting(false);
    }
  };

  return (
    <article className="game-card game-card--delivery">
      <p className="game-card__desc">{game.description}</p>
      <div className="game-card__meter">
        <div className="meter">
          <div className="meter__fill" style={{ width: `${Math.min(100, (earned / Math.max(1, game.dailyCap)) * 100)}%` }} />
        </div>
        <span>
          <Coins amount={earned} size={16} /> of {game.dailyCap} today
        </span>
      </div>
      <button className="btn btn--sun btn--big" onClick={start} disabled={starting}>
        {starting ? 'Getting the bike ready...' : 'Start delivery run'}
      </button>
    </article>
  );
}
