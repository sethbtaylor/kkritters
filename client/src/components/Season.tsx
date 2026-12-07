// The town's season: a badge for the page head, and what drifts through the air (snow, leaves,
// petals, butterflies). The map itself changes color with the `tmap--<season>` class.
import { useMemo } from 'react';
import { SEASON_NAMES, type Season } from '@kk/shared';

/** How many bits drift through the air. */
const COUNT: Record<Season, number> = { winter: 42, autumn: 24, spring: 24, summer: 7 };

export function SeasonSky({ season }: { season: Season }) {
  const bits = useMemo(
    () =>
      Array.from({ length: COUNT[season] }, () => ({
        left: Math.random() * 100,
        top: 10 + Math.random() * 70,
        delay: -Math.random() * 14,
        duration: season === 'summer' ? 5 + Math.random() * 5 : 7 + Math.random() * 8,
        size: 0.6 + Math.random() * 0.8,
        sway: (Math.random() * 2 - 1) * 60,
      })),
    [season],
  );
  return (
    <div className={`sky sky--${season}`} aria-hidden>
      {bits.map((b, i) => (
        <span
          key={i}
          className="sky__bit"
          style={
            {
              left: `${b.left}%`,
              top: season === 'summer' ? `${b.top}%` : undefined,
              animationDelay: `${b.delay}s`,
              animationDuration: `${b.duration}s`,
              '--s': b.size,
              '--sway': `${b.sway}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** A little drawing of each season. */
function SeasonIcon({ season }: { season: Season }) {
  const ink = { stroke: '#2a2350', strokeWidth: 2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
      {season === 'winter' && (
        <g {...ink} fill="none" stroke="#3F8CC9" strokeWidth={2.4}>
          <path d="M13 3 V 23 M4.3 8 L 21.7 18 M4.3 18 L 21.7 8" />
          <path d="M10 5 L 13 8 L 16 5 M10 21 L 13 18 L 16 21" />
        </g>
      )}
      {season === 'autumn' && (
        <g {...ink}>
          <path d="M13 3 C 20 6, 23 13, 13 23 C 3 13, 6 6, 13 3 Z" fill="#E8742C" />
          <path d="M13 6 V 24" fill="none" />
        </g>
      )}
      {season === 'spring' && (
        <g {...ink}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="13" cy="7.5" rx="3.6" ry="5" fill="#FFB3CF" transform={`rotate(${a} 13 13)`} />
          ))}
          <circle cx="13" cy="13" r="3" fill="#FFD23F" />
        </g>
      )}
      {season === 'summer' && (
        <g {...ink}>
          <path d="M13 1.5 V 5 M13 21 V 24.5 M1.5 13 H 5 M21 13 H 24.5 M4.9 4.9 L 7.3 7.3 M18.7 18.7 L 21.1 21.1 M4.9 21.1 L 7.3 18.7 M18.7 7.3 L 21.1 4.9" fill="none" />
          <circle cx="13" cy="13" r="6" fill="#FFD23F" />
        </g>
      )}
    </svg>
  );
}

export function SeasonBadge({ season }: { season: Season }) {
  return (
    <span className={`season-badge season-badge--${season}`}>
      <SeasonIcon season={season} />
      {SEASON_NAMES[season]} in town
    </span>
  );
}
