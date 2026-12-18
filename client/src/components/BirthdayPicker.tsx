// Month + day dropdowns for a birthday (no year: we only need to know when to celebrate).
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export interface BirthdayDraft {
  month: number | '';
  day: number | '';
}

export const birthdayText = (b: { month: number; day: number }) => `${MONTHS[b.month - 1]} ${b.day}`;

export function BirthdayPicker({ value, onChange }: { value: BirthdayDraft; onChange: (b: BirthdayDraft) => void }) {
  const maxDay = value.month ? DAYS_IN_MONTH[value.month - 1]! : 31;
  return (
    <span className="bday-picker">
      <select
        aria-label="Birthday month"
        value={value.month}
        onChange={(e) => {
          const month = e.target.value ? Number(e.target.value) : '';
          const max = month ? DAYS_IN_MONTH[month - 1]! : 31;
          onChange({ month, day: value.day && value.day > max ? max : value.day });
        }}
      >
        <option value="">Month</option>
        {MONTHS.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </select>
      <select aria-label="Birthday day" value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value ? Number(e.target.value) : '' })}>
        <option value="">Day</option>
        {Array.from({ length: maxDay }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </span>
  );
}
