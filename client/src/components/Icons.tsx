// Small chunky UI icons. Original designs; 24x24 grid with thick ink outlines.
import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 24, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--ink)"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const CoinIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9.5" fill="#FFD23F" />
    <circle cx="12" cy="12" r="6.2" fill="#FFE27A" stroke="#E8A317" strokeWidth={1.6} />
    <path d="M12 8.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" fill="#E8A317" stroke="none" />
  </Icon>
);

export const BowlIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 8c0-2 2-2 2-4M12 8c0-2 2-2 2-4" stroke="#FF8C42" />
    <path d="M3 11h18a9 7 0 0 1-18 0z" fill="#FF8C42" />
    <path d="M8 20h8" />
  </Icon>
);

export const HeartIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 20s-8-4.7-8-10.4A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.6C20 15.3 12 20 12 20z" fill="#F15BB5" />
  </Icon>
);

/** A wrapped present with a ribbon and bow. */
export const GiftIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="10" width="17" height="10.5" rx="1.6" fill="#9B5DE5" />
    <rect x="2.5" y="7" width="19" height="4" rx="1.4" fill="#B98AF0" />
    <path d="M12 7v13.5" stroke="#FFD23F" strokeWidth={3} />
    <path d="M12 7v13.5" />
    <path d="M12 7C10 3.5 6.5 4 7.2 6.1 7.6 7 9.5 7 12 7zM12 7c2-3.5 5.5-3 4.8-.9C16.4 7 14.5 7 12 7z" fill="#FFD23F" />
  </Icon>
);

/** Two arrows passing each other: a swap. */
export const TradeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 8.5h12.5V5.5L21 9.5l-4.5 4v-3H4z" fill="#3DDC97" />
    <path d="M20 15.5H7.5v-3L3 16.5l4.5 4v-3H20z" fill="#FFD23F" />
  </Icon>
);

export const LeafIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15z" fill="#3DDC97" />
    <path d="M5 19c3-5 6-8 10-10" />
  </Icon>
);

export const BallIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" fill="#F15BB5" />
    <path d="M4 10c5 2 11 2 16 0M5 15c4 2 10 2 14 0" />
  </Icon>
);

export const MoonIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19 15A8 8 0 0 1 9 4a8 8 0 1 0 10 11z" fill="#5BC8F5" />
  </Icon>
);

export const HomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 11.5L12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="#FFD23F" />
  </Icon>
);

export const ShopIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10h16v10H4z" fill="#FFF" />
    <path d="M3 10l2-6h14l2 6c0 1.5-1.5 2.5-3 2.5S15 11.5 15 10c0 1.5-1.5 2.5-3 2.5S9 11.5 9 10c0 1.5-1.5 2.5-3 2.5S3 11.5 3 10z" fill="#F15BB5" />
    <path d="M10 20v-4h4v4" />
  </Icon>
);

export const BagIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 8h14l-1 12H6z" fill="#5BC8F5" />
    <path d="M9 8a3 3 0 0 1 6 0" />
  </Icon>
);

export const MailIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" fill="#FFF" />
    <path d="m4 7 8 6 8-6" stroke="#F15BB5" />
  </Icon>
);

export const TreeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 21v-6" strokeWidth={3} />
    <path d="M12 3c-4 0-6 3-5.5 5.5C4 9.5 4 14 8 14.5c1 1.5 7 1.5 8 0 4-.5 4-5 1.5-6C18 6 16 3 12 3z" fill="#5EE6A8" />
    <circle cx="9.5" cy="9" r="1.2" fill="#FF5A6E" stroke="none" />
    <circle cx="14.5" cy="11" r="1.2" fill="#FF5A6E" stroke="none" />
  </Icon>
);

export const CarIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 15v-3a2 2 0 0 1 2-2l2-4h8l3 4a2 2 0 0 1 3 2v3z" fill="#F772BD" />
    <circle cx="7.5" cy="16" r="2.4" fill="#5A547A" />
    <circle cx="17" cy="16" r="2.4" fill="#5A547A" />
    <path d="M8.5 10h8" />
  </Icon>
);

export const TrophyIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="#FFD23F" />
    <path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8" />
  </Icon>
);

export const LockIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    <rect x="5" y="11" width="14" height="10" rx="2.5" fill="#FFD23F" />
    <path d="M12 15v2" />
  </Icon>
);

export const MoreIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="5" cy="12" r="2" fill="var(--ink)" />
    <circle cx="12" cy="12" r="2" fill="var(--ink)" />
    <circle cx="19" cy="12" r="2" fill="var(--ink)" />
  </Icon>
);

export const PawIcon = (p: IconProps) => (
  <Icon {...p}>
    <ellipse cx="12" cy="16" rx="5" ry="4" fill="#B18CF2" />
    <circle cx="6" cy="10" r="2" fill="#B18CF2" />
    <circle cx="10" cy="6.5" r="2" fill="#B18CF2" />
    <circle cx="14" cy="6.5" r="2" fill="#B18CF2" />
    <circle cx="18" cy="10" r="2" fill="#B18CF2" />
  </Icon>
);

export const ShirtIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3c0 2-2 3-4 3S8 6 8 4z" fill="#FFD23F" />
  </Icon>
);

export const LampIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 11l2-7h6l2 7z" fill="#FF8C42" />
    <path d="M12 11v8M8 20h8" />
  </Icon>
);

export const DiceIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="16" rx="4" fill="#FFF" />
    <circle cx="9" cy="9" r="1.2" fill="var(--ink)" />
    <circle cx="15" cy="15" r="1.2" fill="var(--ink)" />
    <circle cx="12" cy="12" r="1.2" fill="var(--ink)" />
  </Icon>
);

export const GameIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 8h12a4 4 0 0 1 4 4v1a5 5 0 0 1-9 3h-2a5 5 0 0 1-9-3v-1a4 4 0 0 1 4-4z" fill="#5EE6A8" />
    <path d="M7 11v4M5 13h4" />
    <circle cx="16" cy="12" r="1.2" fill="var(--ink)" />
    <circle cx="18.5" cy="14.5" r="1.2" fill="var(--ink)" />
  </Icon>
);

export const HatIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 17c1-5 3-11 9-13-1 3 0 9 3 13z" fill="#B18CF2" />
    <ellipse cx="12" cy="17.5" rx="9" ry="2.5" fill="#B18CF2" />
  </Icon>
);

export const WallpaperIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="16" rx="3" fill="#FFD6EC" />
    <circle cx="9" cy="9" r="1.5" fill="#F15BB5" stroke="none" />
    <circle cx="15" cy="15" r="1.5" fill="#F15BB5" stroke="none" />
    <circle cx="15" cy="9" r="1" fill="#F15BB5" stroke="none" />
    <circle cx="9" cy="15" r="1" fill="#F15BB5" stroke="none" />
  </Icon>
);

export const DoorIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17z" fill="#B18CF2" />
    <circle cx="13" cy="12.5" r="1.2" fill="var(--ink)" />
    <path d="M3 21h16M19 8l2 2-2 2M16 10h5" />
  </Icon>
);

export const TownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 21h20" />
    <path d="M3 21v-8l4-3 4 3v8z" fill="#FF8C42" />
    <path d="M12 21V8h9v13z" fill="#5BC8F5" />
    <path d="M15 11h3M15 14h3M15 17h3" strokeWidth={1.6} />
  </Icon>
);

/** An open storybook: the game guide. */
export const GuideIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 6.5C9.6 4.8 6.6 4.4 3 5v13.5c3.6-.6 6.6-.2 9 1.5z" fill="#9B5DE5" />
    <path d="M12 6.5c2.4-1.7 5.4-2.1 9-1.5v13.5c-3.6-.6-6.6-.2-9 1.5z" fill="#5BC8F5" />
    <path d="M12 6.5V20" />
    <path d="M17 9.2l.6 1.2 1.3.2-.9.9.2 1.3-1.2-.6-1.2.6.2-1.3-.9-.9 1.3-.2z" fill="#FFD23F" strokeWidth={1.2} />
  </Icon>
);

/** Chunky arrow for the town's walk/drive buttons. Flip it with style for the other way. */
export const ArrowIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 9h8V4l8 8-8 8v-5H4z" fill="#FFD23F" />
  </Icon>
);

export const BackIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M15 5l-7 7 7 7" strokeWidth={3} />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" strokeWidth={3} />
  </Icon>
);
