// The Job Office board: pick a job, send a pet off to work, and pick it up when the shift is
// over. The server keeps the clock and decides the pay; this only shows the countdown.
import { useState, type ReactNode } from 'react';
import type { Job, PetDTO } from '@kk/shared';
import { useCatalogLookup, useJobActions, useJobs, usePets } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown, useLiveStats } from '../lib/hooks.ts';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox, Loading } from './ui.tsx';

const shiftLength = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;

export function JobBoard() {
  const catalog = useCatalogLookup();
  const pets = usePets();
  const jobs = useJobs();
  const [jobId, setJobId] = useState<string | null>(null);

  if (!catalog || pets.isLoading || jobs.isLoading) return <Loading />;
  if (pets.error || jobs.error) return <ErrorBox error={pets.error ?? jobs.error} />;
  const list = catalog.jobs.jobs;
  const chosen = list.find((j) => j.id === jobId) ?? list[0]!;
  const left = Math.max(0, (jobs.data?.shiftsPerDay ?? 0) - (jobs.data?.shiftsUsed ?? 0));

  return (
    <div className="jobs">
      <p className="muted">
        {left > 0
          ? `Pick a job, then send a pet to work. ${left} shift${left === 1 ? '' : 's'} left today.`
          : 'No more shifts today. Come back tomorrow!'}
      </p>
      <div className="jobs__list" role="radiogroup" aria-label="Jobs">
        {list.map((job) => (
          <button
            key={job.id}
            role="radio"
            aria-checked={job.id === chosen.id}
            className={`jobs__job ${job.id === chosen.id ? 'is-chosen' : ''}`}
            onClick={() => setJobId(job.id)}
          >
            <strong>{job.name}</strong>
            <span>{job.description}</span>
            <span className="jobs__terms">
              {shiftLength(job.minutes)} · <Coins amount={job.pay} size={16} />
            </span>
          </button>
        ))}
      </div>
      <ul className="jobs__pets">
        {(pets.data ?? []).map((pet) => (
          <JobRow key={pet.id} pet={pet} job={chosen} shiftsLeft={left} />
        ))}
      </ul>
    </div>
  );
}

function JobRow({ pet, job, shiftsLeft }: { pet: PetDTO; job: Job; shiftsLeft: number }) {
  const catalog = useCatalogLookup()!;
  const { stats, mood } = useLiveStats(pet);
  const wait = useCountdown(pet.job?.endsAt ?? null, pet.asOf);
  const { start, collect, quit } = useJobActions();
  const toast = useToast();
  const busy = start.isPending || collect.isPending || quit.isPending;
  const onError = (err: Error) => toast(err.message, 'error');
  const plural = catalog.game.currency.plural;

  let status: string;
  let action: ReactNode;
  if (pet.job) {
    const name = catalog.jobs.jobs.find((j) => j.id === pet.job!.jobId)?.name ?? 'a job';
    if (wait > 0) {
      status = `Working as ${name}. ${formatCountdown(wait)} to go.`;
      action = (
        <button
          className="btn btn--small"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Bring ${pet.name} home early? There's no pay for an unfinished shift.`)) {
              quit.mutate(pet.id, { onSuccess: () => toast(`${pet.name} is back home.`), onError });
            }
          }}
        >
          Come home early
        </button>
      );
    } else {
      status = `Done working as ${name}!`;
      action = (
        <button
          className="btn btn--mint"
          disabled={busy}
          onClick={() =>
            collect.mutate(pet.id, {
              onSuccess: ({ earned }) => toast(`${pet.name} earned ${earned} ${plural}. Great work!`),
              onError,
            })
          }
        >
          Pick up <Coins amount={pet.job.pay} size={18} />
        </button>
      );
    }
  } else {
    const tired = stats.hunger < catalog.jobs.tooTiredBelow || stats.happiness < catalog.jobs.tooTiredBelow;
    status = pet.sick ? 'Feeling poorly. Visit the doctor first.' : tired ? 'Too tired. Try a snack and some play.' : 'Ready to work!';
    action = (
      <button
        className="btn btn--sun"
        disabled={busy || pet.sick || tired || shiftsLeft === 0}
        onClick={() =>
          start.mutate(
            { petId: pet.id, jobId: job.id },
            { onSuccess: () => toast(`${pet.name} is off to work as ${job.name}!`), onError },
          )
        }
      >
        Send to work
      </button>
    );
  }

  return (
    <li className={`jobs__pet ${pet.job ? 'is-working' : ''}`}>
      <PetAvatar speciesId={pet.speciesId} colorId={pet.colorId} outfit={pet.outfit} mood={mood} sick={pet.sick} size={64} />
      <div className="jobs__info">
        <strong>{pet.name}</strong>
        <span className="muted">{status}</span>
      </div>
      {action}
    </li>
  );
}
