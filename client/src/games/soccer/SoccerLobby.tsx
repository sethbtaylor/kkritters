// "Play a friend" on the Pet Soccer start card: wait at the gate for another player, or join
// someone who's already waiting. Challenging a player you meet in town works too (their
// player card has a Play soccer button).
import { useEffect } from 'react';
import { useMe } from '../../api/hooks.ts';
import { useToast } from '../../components/Toast.tsx';
import { useLobbyChat } from '../../lib/chat.ts';
import { soccerLink, useSoccerLink } from '../../lib/soccer.ts';

export function SoccerLobby() {
  const { status } = useLobbyChat(true);
  const { queue, waiting } = useSoccerLink();
  const { data: me } = useMe();
  const toast = useToast();
  const others = queue.filter((p) => p.id !== me?.id);

  useEffect(() => {
    if (status === 'live') soccerLink.look();
  }, [status]);
  // Walked away from the gate: stop waiting.
  useEffect(() => () => soccerLink.unwait(), []);

  const wait = async () => {
    const problem = await soccerLink.wait();
    if (problem) toast(problem, 'error');
  };

  return (
    <div className="soccer-lobby">
      <h3>Play a friend</h3>
      {status !== 'live' ? (
        <p className="muted">Connecting...</p>
      ) : others.length > 0 ? (
        <>
          <p>
            <strong>{others[0]!.displayName}</strong> is waiting for a match!
          </p>
          <button className="btn btn--mint btn--big" onClick={wait}>
            Play {others[0]!.displayName}
          </button>
        </>
      ) : waiting ? (
        <>
          <p>Waiting for another player... Tell a friend to come to the soccer gate!</p>
          <button className="btn btn--plain" onClick={soccerLink.unwait}>
            Stop waiting
          </button>
        </>
      ) : (
        <button className="btn btn--mint btn--big" onClick={wait}>
          Wait for a player
        </button>
      )}
      <p className="muted soccer-lobby__tip">You can also tap a player in town and pick Play soccer.</p>
    </div>
  );
}
