// Draws the pizza or soda you're making, straight from minigames.json: every option has a color
// and an `art` that says how it looks (a sauce spread, pepperoni dots, a cup size, ice...).
import type { ReactNode } from 'react';
import type { KitchenArt, KitchenMinigame } from '@kk/shared';

const INK = '#3b3450';

type Option = KitchenMinigame['steps'][number]['options'][number];

/** Same id, same scatter: toppings stay put while you add more. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
    return ((h ^= h >>> 15) >>> 0) / 4294967296;
  };
}

const darker = (hex: string, t = 0.28) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v * (1 - t));
  return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
};

/** One topping or garnish piece, centered on (x, y). */
function piece(art: KitchenArt, color: string, x: number, y: number, rot: number, s = 1, key?: string | number): ReactNode {
  const t = `translate(${x} ${y}) rotate(${rot}) scale(${s})`;
  const line = { stroke: INK, strokeWidth: 1.2 / s, strokeLinejoin: 'round' as const };
  switch (art) {
    case 'dots':
      return (
        <g key={key} transform={t}>
          <circle r={8} fill={color} {...line} />
          <circle cx={-3} cy={-2} r={1.4} fill={darker(color)} />
          <circle cx={2.5} cy={2.5} r={1.4} fill={darker(color)} />
        </g>
      );
    case 'rings':
      return (
        <g key={key} transform={t}>
          <circle r={5.5} fill="none" stroke={INK} strokeWidth={5.6} />
          <circle r={5.5} fill="none" stroke={color} strokeWidth={3.4} />
        </g>
      );
    case 'caps':
      return (
        <g key={key} transform={t}>
          <path d="M-8 1 A 8 7 0 0 1 8 1 Z" fill={color} {...line} />
          <rect x={-3} y={1} width={6} height={6} rx={1.5} fill="#F2E3CC" {...line} />
        </g>
      );
    case 'strips':
      return <path key={key} transform={t} d="M-9 3 Q 0 -7 9 3" fill="none" stroke={color} strokeWidth={4.5} strokeLinecap="round" />;
    case 'chunks':
      return <rect key={key} transform={t} x={-5} y={-5} width={10} height={10} rx={2} fill={color} {...line} />;
    case 'leaves':
      return (
        <g key={key} transform={t}>
          <ellipse rx={8} ry={4.2} fill={color} {...line} />
          <path d="M-6 0 H 6" stroke={darker(color, 0.35)} strokeWidth={1} />
        </g>
      );
    case 'slice':
      return (
        <g key={key} transform={t}>
          <circle r={10} fill={color} {...line} />
          <circle r={7} fill={`${color}`} stroke="#FFFBE0" strokeWidth={1.6} />
          {[0, 60, 120].map((a) => (
            <path key={a} d="M-7 0 H 7" transform={`rotate(${a})`} stroke="#FFFBE0" strokeWidth={1.2} />
          ))}
        </g>
      );
    case 'cherry':
      return (
        <g key={key} transform={t}>
          <path d="M0 -6 Q 2 -16 9 -19" fill="none" stroke="#5B8A3A" strokeWidth={2} strokeLinecap="round" />
          <circle r={7} fill={color} {...line} />
          <circle cx={-2.5} cy={-2.5} r={1.8} fill="#fff" opacity={0.7} />
        </g>
      );
    case 'cream':
      return (
        <g key={key} transform={t}>
          <ellipse cy={4} rx={16} ry={6} fill={color} {...line} />
          <ellipse cy={-2} rx={11} ry={5.5} fill={color} {...line} />
          <path d="M-6 -6 Q 0 -16 4 -8 Z" fill={color} {...line} />
        </g>
      );
    default:
      return null;
  }
}

/** The pizza: dough, then sauce, cheese and toppings as they're added. */
function Pizza({ picked }: { picked: Option[] }) {
  const sauce = picked.find((o) => o.art === 'spread');
  const cheese = picked.find((o) => o.art === 'cheese');
  const toppings = picked.filter((o) => o.art !== 'spread' && o.art !== 'cheese');
  // A bumpy cheese edge.
  const blob = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2;
    const r = i % 2 ? 62 : 67;
    return `${i ? 'L' : 'M'}${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
  }).join(' ');
  return (
    <>
      <ellipse cx={100} cy={106} rx={88} ry={86} fill={INK} opacity={0.15} />
      <circle cx={100} cy={100} r={86} fill="#E3A85E" stroke={INK} strokeWidth={2.5} />
      <circle cx={100} cy={100} r={76} fill="#F6DCA4" />
      {sauce && <circle cx={100} cy={100} r={72} fill={sauce.color} stroke={darker(sauce.color, 0.15)} strokeWidth={2} />}
      {cheese && <path d={`${blob} Z`} fill={cheese.color} opacity={0.93} stroke={darker(cheese.color, 0.12)} strokeWidth={1.5} strokeLinejoin="round" />}
      {toppings.map((o) => {
        const rand = hash(o.id);
        return (
          <g key={o.id}>
            {Array.from({ length: 7 }, (_, i) => {
              const a = rand() * Math.PI * 2;
              const r = 12 + Math.sqrt(rand()) * 46;
              return piece(o.art, o.color, 100 + Math.cos(a) * r, 100 + Math.sin(a) * r, rand() * 360, 1, i);
            })}
          </g>
        );
      })}
    </>
  );
}

const CUP: Partial<Record<KitchenArt, { h: number; w: number }>> = {
  small: { h: 92, w: 78 },
  medium: { h: 118, w: 88 },
  large: { h: 144, w: 98 },
};

/** The soda: a striped paper cup, the drink, ice and the extras on top. */
function Soda({ picked }: { picked: Option[] }) {
  const size = CUP[picked.find((o) => CUP[o.art])?.art ?? 'medium']!;
  const cupPicked = picked.some((o) => CUP[o.art]);
  const drink = picked.find((o) => o.art === 'fill');
  const ice = picked.some((o) => o.art === 'ice');
  const extras = picked.filter((o) => ['slice', 'cherry', 'leaves', 'cream'].includes(o.art));
  const bottom = 186;
  const top = bottom - size.h;
  const tw = size.w / 2;
  const bw = tw * 0.72;
  const cup = `M${100 - tw} ${top} L${100 + tw} ${top} L${100 + bw} ${bottom} L${100 - bw} ${bottom} Z`;
  const level = top + 10;
  const at = (y: number) => bw + ((tw - bw) * (bottom - y)) / size.h;
  return (
    <g opacity={cupPicked ? 1 : 0.45}>
      <defs>
        <clipPath id="kitchen-cup">
          <path d={cup} />
        </clipPath>
      </defs>
      <ellipse cx={100} cy={bottom + 4} rx={tw} ry={6} fill={INK} opacity={0.15} />
      {/* The straw goes in first so the drink covers its bottom. */}
      <rect x={108} y={top - 34} width={8} height={size.h + 20} rx={3} fill="#FF6F91" stroke={INK} strokeWidth={1.5} transform={`rotate(10 112 ${top})`} />
      <path d={cup} fill="#FFFDF7" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <g clipPath="url(#kitchen-cup)">
        {drink && <rect x={0} y={level} width={200} height={bottom - level} fill={drink.color} opacity={0.92} />}
        {drink &&
          [0.2, 0.45, 0.7, 0.35, 0.6].map((f, i) => (
            <circle key={i} cx={100 - at(level) * 0.6 + f * at(level) * 1.2} cy={level + 14 + i * ((bottom - level - 24) / 5)} r={2.4} fill="#fff" opacity={0.5} />
          ))}
        {ice &&
          [-0.45, 0, 0.42].map((f, i) => (
            <rect key={i} x={100 + f * tw - 9} y={level - 4 + (i % 2) * 7} width={18} height={16} rx={3} fill="#EAF8FF" opacity={0.85} stroke="#9FD3EE" strokeWidth={1.4} transform={`rotate(${i * 17 - 12} ${100 + f * tw} ${level + 4})`} />
          ))}
        {[0.3, 0.62].map((f) => (
          <rect key={f} x={0} y={top + f * size.h} width={200} height={9} fill="#FF6F91" opacity={0.85} />
        ))}
      </g>
      <path d={cup} fill="none" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <rect x={100 - tw - 3} y={top - 4} width={tw * 2 + 6} height={7} rx={3} fill="#FFFDF7" stroke={INK} strokeWidth={2} />
      {extras.map((o, i) =>
        o.art === 'slice'
          ? piece('slice', o.color, 100 - tw + 4, top + 2, -20, 1.1, o.id)
          : o.art === 'cream'
            ? piece('cream', o.color, 100 - 6, top - 6, 0, 1.1 + tw / 120, o.id)
            : o.art === 'cherry'
              ? piece('cherry', o.color, 92, top - (extras.some((e) => e.art === 'cream') ? 20 : 8), 0, 1, o.id)
              : piece('leaves', o.color, 80 + i * 6, top - 6, -30, 1.1, o.id),
      )}
    </g>
  );
}

/** What you're making right now. */
export function KitchenPicture({ look, picked }: { look: KitchenMinigame['look']; picked: Option[] }) {
  return (
    <svg className="kitchen__picture" viewBox="0 0 200 200" role="img" aria-label={picked.length ? picked.map((o) => o.name).join(', ') : `An empty ${look === 'pizza' ? 'pizza' : 'cup'}`}>
      {look === 'pizza' ? <Pizza picked={picked} /> : <Soda picked={picked} />}
    </svg>
  );
}

/** A little picture of one option, for its button and the ticket. */
export function OptionSwatch({ option, size = 34 }: { option: Option; size?: number }) {
  const { art, color } = option;
  let body: ReactNode;
  if (art === 'spread') body = <circle cx={20} cy={20} r={14} fill={color} stroke={INK} strokeWidth={1.6} />;
  else if (art === 'cheese') body = <path d="M6 28 L20 8 L34 28 Z" fill={color} stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />;
  else if (art === 'fill') body = <path d="M20 6 C 28 17, 32 22, 32 26 A 12 12 0 0 1 8 26 C 8 22, 12 17, 20 6 Z" fill={color} stroke={INK} strokeWidth={1.6} />;
  else if (CUP[art]) {
    const k = art === 'small' ? 0.65 : art === 'medium' ? 0.82 : 1;
    const h = 30 * k;
    const w = 13 * k;
    body = <path d={`M${20 - w} ${36 - h} H ${20 + w} L ${20 + w * 0.72} 36 H ${20 - w * 0.72} Z`} fill="#FFFDF7" stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />;
  } else if (art === 'ice' || art === 'noice') {
    body = (
      <>
        <rect x={10} y={10} width={20} height={20} rx={4} fill="#EAF8FF" stroke="#7CBCE0" strokeWidth={2} />
        {art === 'noice' && <path d="M8 32 L32 8" stroke="#E0243A" strokeWidth={3} strokeLinecap="round" />}
      </>
    );
  } else {
    const scale = art === 'cream' ? 0.85 : art === 'slice' || art === 'cherry' ? 1.5 : art === 'strips' ? 1.6 : 1.9;
    body = piece(art, color, 20, art === 'cherry' ? 25 : 20, art === 'strips' ? 0 : -15, scale);
  }
  return (
    <svg className="kitchen__swatch" width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      {body}
    </svg>
  );
}
