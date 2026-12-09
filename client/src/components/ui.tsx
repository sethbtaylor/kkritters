// Small shared building blocks.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { StatEffects, StatKey } from '@kk/shared';
import { useCatalog } from '../api/hooks.ts';
import { effectList, STAT_LABELS } from '../lib/format.ts';
import { BowlIcon, CoinIcon, HeartIcon, LeafIcon } from './Icons.tsx';

export const STAT_ICONS: Record<StatKey, (p: { size?: number }) => ReactNode> = {
  hunger: BowlIcon,
  happiness: HeartIcon,
  health: LeafIcon,
};

const LETTER_TILTS = [-4, 3, -2, 4, -3, 2, -1];

export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const { data } = useCatalog();
  const name = data?.game.gameName ?? '';
  return (
    <span className={`logo logo--${size}`} aria-label={name}>
      {[...name].map((ch, i) => (
        <span
          key={i}
          className="logo__letter"
          style={{ '--i': i, '--tilt': `${LETTER_TILTS[i % LETTER_TILTS.length]}deg` } as CSSProperties}
          aria-hidden
        >
          {ch}
        </span>
      ))}
    </span>
  );
}

/** A coin amount with the currency icon. Briefly pops when the number changes. */
export function Coins({ amount, size = 22, className = '' }: { amount: number; size?: number; className?: string }) {
  const { data } = useCatalog();
  const [pop, setPop] = useState(false);
  const prev = useRef(amount);
  useEffect(() => {
    if (prev.current === amount) return;
    prev.current = amount;
    setPop(true);
    const t = setTimeout(() => setPop(false), 400);
    return () => clearTimeout(t);
  }, [amount]);
  const currency = data?.game.currency;
  const label = currency ? (amount === 1 ? currency.singular : currency.plural) : '';
  return (
    <span className={`coins ${pop ? 'coins--pop' : ''} ${className}`} title={`${amount} ${label}`}>
      <CoinIcon size={size} />
      <span className="coins__amount">{amount.toLocaleString()}</span>
    </span>
  );
}

export function StatBar({ stat, value, compact = false }: { stat: StatKey; value: number; compact?: boolean }) {
  const Icon = STAT_ICONS[stat];
  const pct = Math.round(Math.max(0, Math.min(100, value)));
  const low = pct < 25;
  return (
    <div
      className={`stat stat--${stat} ${compact ? 'stat--compact' : ''} ${low ? 'stat--low' : ''}`}
      data-tip={`${STAT_LABELS[stat]}: ${pct} out of 100`}
    >
      <div className="stat__label">
        <Icon size={compact ? 16 : 22} />
        {!compact && <span>{STAT_LABELS[stat]}</span>}
        <span className="stat__value">{pct}</span>
      </div>
      <div
        className="stat__track"
        role="progressbar"
        aria-label={STAT_LABELS[stat]}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`stat__fill ${pct === 0 ? 'stat__fill--empty' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function EffectChips({ effects }: { effects: StatEffects | undefined }) {
  const list = effectList(effects);
  if (!list.length) return null;
  return (
    <span className="chips">
      {list.map(({ stat, value }) => {
        const Icon = STAT_ICONS[stat];
        return (
          <span key={stat} className={`chip chip--${stat}`} data-tip={`${value > 0 ? '+' : ''}${value} ${STAT_LABELS[stat].toLowerCase()}`}>
            <Icon size={14} />
            {value > 0 ? '+' : ''}
            {value}
          </span>
        );
      })}
    </span>
  );
}

export function Loading({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="loading__dot" />
      <span className="loading__dot" />
      <span className="loading__dot" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : 'Something went wrong.';
  return <div className="error-box">{message}</div>;
}
