// The daily spin wheel. The server has already picked the prize when the wheel starts
// turning; the animation just lands on the slice it was told.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { SpinResponse, WheelPrize } from '@kk/shared';
import { useCatalogLookup, useSpinWheel, useWheel, type CatalogLookup } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { BackIcon, CoinIcon } from '../components/Icons.tsx';
import { useToast } from '../components/Toast.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown } from '../lib/hooks.ts';

const SLICE_COLORS = ['var(--sun)', 'var(--sky-light)', 'var(--berry-light)', 'var(--mint-light)', 'var(--tangerine-light)'];
const SPIN_MS = 4200;
const RADIUS = 100;

const mod = (n: number, m: number) => ((n % m) + m) % m;

function prizeLabel(prize: WheelPrize, catalog: CatalogLookup) {
  if (prize.kind === 'coins') {
    const { singular, plural } = catalog.game.currency;
    return `${prize.amount} ${prize.amount === 1 ? singular : plural}`;
  }
  const name = catalog.item(prize.itemId)?.name ?? prize.itemId;
  return prize.quantity > 1 ? `${name} ×${prize.quantity}` : name;
}

function PrizeIcon({ prize, size }: { prize: WheelPrize; size: number }) {
  return prize.kind === 'coins' ? <CoinIcon size={size} /> : <ItemIcon itemId={prize.itemId} size={size} />;
}

export function WheelPage() {
  const catalog = useCatalogLookup();
  const wheel = useWheel();
  const { spin, reveal } = useSpinWheel();
  const toast = useToast();
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState<SpinResponse | null>(null);
  const [won, setWon] = useState<SpinResponse | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unrevealed = useRef<SpinResponse | null>(null);
  const wait = useCountdown(wheel.data?.nextSpinAt ?? null, wheel.data?.asOf ?? '');

  // Leaving mid-spin still updates the coin badge and bag.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (unrevealed.current) reveal(unrevealed.current);
    },
    [reveal],
  );

  if (!catalog || wheel.isLoading) return <Loading />;
  if (wheel.error || !wheel.data) return <ErrorBox error={wheel.error} />;
  const { prizes } = spinning ?? wheel.data;
  const busy = !!spinning || spin.isPending;
  const lastPrize = wheel.data.prizes.find((p) => p.id === wheel.data.lastPrizeId);

  const onSpin = () => {
    setWon(null);
    spin.mutate(undefined, {
      onSuccess: (res) => {
        const slice = 360 / res.prizes.length;
        const index = Math.max(0, res.prizes.findIndex((p) => p.id === res.prizeId));
        // Stop somewhere inside the slice rather than dead center. Looks only: the prize is already decided.
        const wobble = (Math.random() - 0.5) * slice * 0.6;
        const target = mod(-(index * slice + slice / 2 + wobble), 360);
        setRotation((r) => r - mod(r, 360) + 5 * 360 + target);
        setSpinning(res);
        unrevealed.current = res;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        timer.current = setTimeout(
          () => {
            unrevealed.current = null;
            reveal(res);
            setSpinning(null);
            setWon(res);
          },
          reduced ? 300 : SPIN_MS + 150,
        );
      },
      onError: (err) => toast(err.message, 'error'),
    });
  };

  const wonPrize = won?.prizes.find((p) => p.id === won.prizeId);

  return (
    <div className="game-page wheel-page">
      <Link to="/town/arcade" className="back-link">
        <BackIcon size={18} /> Back to the Arcade
      </Link>
      <h1 className="game-page__title">Daily Spin</h1>
      <p className="wheel-page__intro">
        One free spin every {wheel.data.cooldownHours} hours. Land on {catalog.game.currency.plural} or a surprise for
        your pet!
      </p>

      <div className="wheel">
        <WheelDisc prizes={prizes} rotation={rotation} catalog={catalog} />
        <WheelPointer />
      </div>

      {wonPrize && (
        <div className="card wheel-win" role="status">
          <PrizeIcon prize={wonPrize} size={56} />
          <div>
            <p className="result__label">You won</p>
            <p className="wheel-win__prize">{prizeLabel(wonPrize, catalog)}</p>
            {wonPrize.kind === 'item' && (
              <Link to="/inventory" className="wheel-win__link">
                See it in your Bag
              </Link>
            )}
          </div>
        </div>
      )}

      <button className="btn btn--sun btn--big" disabled={busy || wait > 0} onClick={onSpin}>
        {busy ? 'Spinning...' : wait > 0 ? `Next spin in ${formatCountdown(wait)}` : 'Spin!'}
      </button>
      {!won && !busy && wait > 0 && lastPrize && (
        <p className="muted">Your last spin won {prizeLabel(lastPrize, catalog)}.</p>
      )}

      <details className="card wheel-odds">
        <summary>Prizes and chances</summary>
        <ul>
          {wheel.data.prizes.map((p) => (
            <li key={p.id}>
              <PrizeIcon prize={p} size={32} />
              <span>{prizeLabel(p, catalog)}</span>
              <span className="wheel-odds__chance">{p.chance}%</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function WheelPointer() {
  const { data: manifest } = useManifest();
  const src = manifest?.ui['wheel-pointer']?.src;
  return src ? <img className="wheel__pointer" src={assetUrl(src)} alt="" draggable={false} /> : null;
}

/** Equal slices clockwise from the top, whatever the odds; the odds are listed below the wheel. */
function WheelDisc({ prizes, rotation, catalog }: { prizes: WheelPrize[]; rotation: number; catalog: CatalogLookup }) {
  const { data: manifest } = useManifest();
  const n = prizes.length;
  const slice = 360 / n;
  const point = (deg: number, r: number) => {
    const rad = (deg * Math.PI) / 180;
    return `${(r * Math.sin(rad)).toFixed(2)} ${(-r * Math.cos(rad)).toFixed(2)}`;
  };
  // Fit the icon inside its slice: narrower slices on wheels with more prizes.
  const icon = Math.min(36, 2 * 68 * Math.sin(Math.PI / n) * 0.7);
  const colorFor = (i: number) => {
    const c = SLICE_COLORS.length;
    // Don't let the last slice match the first one it sits next to.
    return SLICE_COLORS[i === n - 1 && i % c === 0 ? 1 : i % c];
  };

  return (
    <svg className="wheel__disc" viewBox="-110 -110 220 220" style={{ transform: `rotate(${rotation}deg)` }} aria-hidden>
      <circle r="106" fill="var(--card)" stroke="var(--ink)" strokeWidth="5" />
      {prizes.map((prize, i) => {
        const art = prize.kind === 'item' ? manifest?.items[prize.itemId] : undefined;
        const label = prize.kind === 'coins' ? String(prize.amount) : prize.quantity > 1 ? `×${prize.quantity}` : '';
        return (
          <g key={prize.id}>
            <path
              d={`M0 0L${point(i * slice, RADIUS)}A${RADIUS} ${RADIUS} 0 0 1 ${point((i + 1) * slice, RADIUS)}Z`}
              fill={colorFor(i)}
              stroke="var(--ink)"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <g transform={`rotate(${i * slice + slice / 2})`}>
              {prize.kind === 'coins' ? (
                <CoinIcon size={icon} x={-icon / 2} y={-68 - icon / 2} />
              ) : art ? (
                <image href={assetUrl(art.src)} x={-icon / 2} y={-68 - icon / 2} width={icon} height={icon} />
              ) : (
                <text className="wheel__label" y={-68}>
                  {(catalog.item(prize.itemId)?.name ?? '?').slice(0, 2)}
                </text>
              )}
              {label && (
                <text className="wheel__label" y={-38}>
                  {label}
                </text>
              )}
            </g>
          </g>
        );
      })}
      {prizes.map((_, i) => {
        const [cx, cy] = point(i * slice, 103).split(' ');
        return <circle key={i} cx={cx} cy={cy} r="3" fill="var(--sun)" stroke="var(--ink)" strokeWidth="1.5" />;
      })}
      <circle r="17" fill="var(--paper)" stroke="var(--ink)" strokeWidth="4" />
      <circle r="6" fill="var(--sun)" stroke="var(--ink)" strokeWidth="2" />
    </svg>
  );
}
