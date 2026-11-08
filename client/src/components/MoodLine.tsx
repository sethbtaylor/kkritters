// The one line that says how a pet is doing. A sick pet gets a button to the doctor instead.
import { useNavigate } from 'react-router';
import type { Mood, PetDTO } from '@kk/shared';
import { arriveAt } from '../town/memory.ts';

const LINES: Record<Mood, (name: string) => string> = {
  happy: (n) => `${n} is feeling fantastic!`,
  okay: (n) => `${n} is doing okay.`,
  sad: (n) => `${n} looks a little down...`,
  // Low Health without being sick: food and rest fix it.
  sick: (n) => `${n} isn't feeling well. Try food and a nap!`,
};

export function MoodLine({ pet, mood }: { pet: PetDTO; mood: Mood }) {
  const navigate = useNavigate();
  if (!pet.sick) return <p className={`mood-line mood-line--${mood}`}>{LINES[mood](pet.name)}</p>;
  return (
    <div className="mood-line mood-line--sick mood-line--doctor">
      <span>{pet.name} caught a cold! The doctor in town can help.</span>
      <button
        className="btn btn--small btn--berry"
        onClick={() => {
          arriveAt('doctor', pet.id);
          navigate('/town/doctor');
        }}
      >
        Go to the doctor
      </button>
    </div>
  );
}
