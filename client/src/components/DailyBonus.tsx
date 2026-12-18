// The popup that shows the daily login bonus (and the birthday present) when the game opens.
// The server pays it; this only shows what came back. Players who haven't told us their
// birthday yet are asked for it here.
import { useState } from 'react';
import type { BonusClaimResponse } from '@kk/shared';
import { useCatalog, useClaimBonus, useSetBirthday } from '../api/hooks.ts';
import { BirthdayPicker, birthdayText, type BirthdayDraft } from './BirthdayPicker.tsx';
import { Modal } from './Modal.tsx';
import { Coins, ErrorBox } from './ui.tsx';

export function DailyBonus({ result, onClose }: { result: BonusClaimResponse; onClose: () => void }) {
  const { data: catalog } = useCatalog();
  const claim = useClaimBonus();
  const saveBirthday = useSetBirthday();
  const [draft, setDraft] = useState<BirthdayDraft>({ month: '', day: '' });
  // Saving a birthday that happens to be today pays the present right away.
  const [lateBirthday, setLateBirthday] = useState<number | null>(null);
  if (!catalog) return null;
  const { streak: amounts } = catalog.game.loginBonus;
  const { daily, birthday, user } = result;
  const dayInLoop = daily ? ((daily.streak - 1) % amounts.length) + 1 : 0;
  const present = birthday?.amount ?? lateBirthday;

  const save = () => {
    if (!draft.month || !draft.day) return;
    saveBirthday.mutate(
      { month: draft.month, day: draft.day },
      { onSuccess: () => claim.mutate(undefined, { onSuccess: (r) => r.birthday && setLateBirthday(r.birthday.amount) }) },
    );
  };
  const savedBirthday = saveBirthday.data?.user.birthday ?? user.birthday;

  return (
    <Modal
      title={present ? 'Happy birthday!' : 'Daily bonus!'}
      onClose={onClose}
      footer={
        <button className="btn btn--sun btn--big" onClick={onClose}>
          Yay, thanks!
        </button>
      }
    >
      <div className="bonus">
        {present && (
          <div className="bonus__birthday">
            <p className="bonus__big">Happy birthday, {user.displayName}!</p>
            <p>
              Here's a birthday present: <Coins amount={present} size={22} />
            </p>
          </div>
        )}
        {daily && (
          <>
            <p className="bonus__big">
              +<Coins amount={daily.amount} size={26} />
            </p>
            <p>{daily.streak > 1 ? `${daily.streak} days in a row! Keep it up.` : 'Thanks for stopping by today!'}</p>
            <ol className="bonus__ladder" aria-label="Daily bonus streak">
              {amounts.map((amount, i) => {
                const day = i + 1;
                const state = day < dayInLoop ? 'done' : day === dayInLoop ? 'today' : 'later';
                return (
                  <li key={day} className={`bonus__day bonus__day--${state}`}>
                    <span className="bonus__day-label">Day {day}</span>
                    <span className="bonus__day-amount">{amount}</span>
                  </li>
                );
              })}
            </ol>
            <p className="muted">
              Come back tomorrow for <Coins amount={result.tomorrow} size={16} />. Miss a day and it starts over.
            </p>
          </>
        )}

        <div className="bonus__bday-ask">
          {savedBirthday ? (
            !present && <p className="muted">Your birthday: {birthdayText(savedBirthday)}. There's a present waiting on the day!</p>
          ) : (
            <>
              <p>
                <strong>When's your birthday?</strong> You get <Coins amount={catalog.game.loginBonus.birthdayCoins} size={16} /> on the day!
              </p>
              <div className="bonus__bday-row">
                <BirthdayPicker value={draft} onChange={setDraft} />
                <button className="btn btn--mint btn--small" onClick={save} disabled={!draft.month || !draft.day || saveBirthday.isPending}>
                  Save
                </button>
              </div>
              <small className="muted">You can only set this once, so pick carefully.</small>
              {saveBirthday.error && <ErrorBox error={saveBirthday.error} />}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
