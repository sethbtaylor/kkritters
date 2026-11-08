// Soccer challenges, shown on every page while the town connection is open: someone asking
// you to play, or the challenge you sent. When a match is made (a challenge said yes, or two
// players waiting at the gate), both players are taken to the match.
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { SOCCER_GAME_ID } from '@kk/shared';
import { soccerLink, useSoccerLink } from '../lib/soccer.ts';
import { BallIcon } from './Icons.tsx';
import { useToast } from './Toast.tsx';

export function SoccerInvites() {
  const { incoming, outgoing, matchedId, note } = useSoccerLink();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  useEffect(() => {
    if (!matchedId) return;
    soccerLink.takeMatched();
    navigate(`/games/${SOCCER_GAME_ID}?match=${encodeURIComponent(matchedId)}`);
  }, [matchedId, navigate]);

  useEffect(() => {
    if (note) toast(note.text, 'info');
    // Only when a new note arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.n]);

  // Already in a match: answering would only say you're busy.
  const inMatch = location.search.includes('match=');
  if ((!incoming.length || inMatch) && !outgoing) return null;

  return (
    <div className="soccer-invites" role="status">
      {!inMatch &&
        incoming.map((c) => (
          <div key={c.id} className="soccer-invite">
            <BallIcon size={26} />
            <p>
              <strong>{c.from.displayName}</strong> wants to play soccer with you!
            </p>
            <div className="soccer-invite__actions">
              <button className="btn btn--sun btn--small" onClick={() => soccerLink.answer(c.id, true)}>
                Let's play!
              </button>
              <button className="btn btn--plain btn--small" onClick={() => soccerLink.answer(c.id, false)}>
                No thanks
              </button>
            </div>
          </div>
        ))}
      {outgoing && (
        <div className="soccer-invite">
          <BallIcon size={26} />
          <p>Waiting for {outgoing.name} to say yes to soccer...</p>
          <div className="soccer-invite__actions">
            <button className="btn btn--plain btn--small" onClick={soccerLink.uncall}>
              Take it back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Play soccer" on a player's card. Only for players who are online. */
export function ChallengeButton({ userId, name, online }: { userId: string; name: string; online: boolean }) {
  const { outgoing } = useSoccerLink();
  const toast = useToast();
  if (!online) return null;
  if (outgoing?.userId === userId) return <span className="muted">Asked {name} to play soccer</span>;
  return (
    <button
      className="btn btn--mint"
      onClick={async () => {
        const problem = await soccerLink.challenge(userId, name);
        if (problem) toast(problem, 'error');
      }}
    >
      <BallIcon size={18} /> Play soccer
    </button>
  );
}
