// The day's challenges: shared by the full /challenges page and the in-game Challenges window.
import type { ChallengeDTO } from '@kk/shared';
import { useChallenges } from '../api/hooks.ts';
import { TrophyIcon } from './Icons.tsx';
import { Coins, ErrorBox, Loading } from './ui.tsx';

export function ChallengesContents() {
  const challenges = useChallenges();

  if (challenges.isLoading) return <Loading />;
  if (challenges.error) return <ErrorBox error={challenges.error} />;
  const list = challenges.data?.challenges ?? [];
  const doneCount = list.filter((c) => c.done).length;

  return (
    <>
      <p className="muted">
        {doneCount} of {list.length} done today. New ones tomorrow.
      </p>
      <div className="challenge-list">
        {list.map((c) => (
          <ChallengeCard key={c.id} challenge={c} />
        ))}
      </div>
    </>
  );
}

function ChallengeCard({ challenge }: { challenge: ChallengeDTO }) {
  const pct = Math.min(100, (challenge.progress / Math.max(1, challenge.target)) * 100);
  return (
    <article className={`card challenge-card ${challenge.done ? 'challenge-card--done' : ''}`}>
      <div className="challenge-card__badge" aria-hidden>
        <TrophyIcon size={26} />
      </div>
      <div className="challenge-card__body">
        <strong>{challenge.label}</strong>
        <p className="challenge-card__desc">{challenge.description}</p>
        <div className="meter">
          <div className="meter__fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="challenge-card__progress">
          {Math.min(challenge.progress, challenge.target)} of {challenge.target}
        </span>
      </div>
      <div className="challenge-card__reward">
        <Coins amount={challenge.bonusCoins} size={18} />
        {challenge.done && <span className="challenge-card__claimed">Claimed!</span>}
      </div>
    </article>
  );
}
