import { createContext, useCallback, useContext, useMemo, type CSSProperties } from 'react';
import type { ClothingSlot, Mood } from '@kk/shared';
import { useCatalogLookup } from '../api/hooks.ts';
import { InlineSvg } from './InlineSvg.tsx';
import { dressPetSvg } from './garments.ts';
import { assetUrl, useFit, useManifest, WORN_ASPECT } from './manifest.ts';

/** What the pet is doing; drives a CSS animation (and closed eyes for "nap"). */
export type PetPose = 'idle' | 'walk' | 'nap' | 'sit' | 'watch' | 'scratch' | 'read' | 'play' | 'eat' | 'hop' | 'cuddle' | 'sniff';

interface Props {
  speciesId: string;
  colorId: string;
  outfit?: Partial<Record<ClothingSlot, string>>;
  mood?: Mood;
  pose?: PetPose;
  /** Caught a cold: looks pale even while walking or doing things. */
  sick?: boolean;
  size?: number;
  /** Change this value to replay the little "boing" animation. */
  bounceKey?: string | number;
  className?: string;
}

/** Set to true around pictures that are under water (the Coral Reef Home): sea pets swim free there
 *  instead of rolling around in their water ball. */
export const UnderwaterContext = createContext(false);

// Shoes first, hat last, so the hat sits on top.
const LAYER_ORDER: ClothingSlot[] = ['shoes', 'shirt', 'hat'];

export function PetAvatar({ speciesId, colorId, outfit, mood = 'okay', pose, sick = false, size = 160, bounceKey, className = '' }: Props) {
  const { data: manifest } = useManifest();
  const { data: fits } = useFit();
  const catalog = useCatalogLookup();
  const art = manifest?.species[speciesId];
  // A top is built from this pet's own torso and arms, inside its picture (not pasted on top).
  const topDef = outfit?.shirt ? manifest?.items[outfit.shirt]?.top : undefined;
  const fit = fits?.[speciesId];
  const dressed = !!topDef && !!fit && art?.colorMode === 'tint';
  const dress = useCallback((text: string) => dressPetSvg(text, fit, topDef), [fit, topDef]);
  const color = catalog?.color(colorId);
  const species = catalog?.speciesById(speciesId);
  const name = species?.name ?? speciesId;
  // On land a sea pet rides in a ball of water.
  const underwater = useContext(UnderwaterContext);
  const inBall = !!species?.marine && !underwater;
  // Each pet blinks on its own rhythm.
  const blinkDelay = useMemo(() => `${(Math.random() * 5).toFixed(2)}s`, []);

  const style = {
    width: size,
    height: size,
    '--pet-main': color?.hex ?? '#ccc',
    '--pet-shade': color?.shade ?? '#999',
    '--blink-delay': blinkDelay,
  } as CSSProperties;

  return (
    <div
      className={`pet-avatar ${pose ? `pose-${pose}` : `mood-${mood}`} ${sick ? 'is-sick' : ''} ${inBall ? 'is-in-ball' : ''} ${className}`}
      style={style}
      role="img"
      aria-label={name}
    >
      {inBall && <div className="pet-avatar__ball" aria-hidden="true" />}
      <div className="pet-avatar__body" key={bounceKey}>
        {art ? (
          art.colorMode === 'variants' ? (
            <img src={assetUrl(art.variants?.[colorId] ?? art.src)} alt="" draggable={false} />
          ) : (
            <InlineSvg src={assetUrl(art.src)} className="pet-avatar__svg" transform={dressed ? dress : undefined} />
          )
        ) : (
          manifest && <span className="pet-avatar__missing">?</span>
        )}
        {art &&
          outfit &&
          LAYER_ORDER.filter((slot) => outfit[slot] && !(slot === 'shirt' && dressed)).map((slot) => {
            const anchor = art.anchors?.[slot];
            const itemArt = manifest?.items[outfit[slot]!];
            const src = itemArt?.worn ?? itemArt?.src;
            if (!anchor || !src) return null;
            // The avatar box is square, so % width and % height compare directly.
            const squash = anchor.height ? anchor.height / (anchor.width * WORN_ASPECT[slot]) : 1;
            return (
              <img
                key={slot}
                className={`pet-avatar__wear pet-avatar__wear--${slot}`}
                src={assetUrl(src)}
                alt=""
                draggable={false}
                style={{
                  left: `${anchor.x}%`,
                  top: `${anchor.y}%`,
                  width: `${anchor.width}%`,
                  transform: `translate(-50%, -50%)${anchor.rotate ? ` rotate(${anchor.rotate}deg)` : ''}${squash !== 1 ? ` scaleY(${squash.toFixed(3)})` : ''}`,
                }}
              />
            );
          })}
      </div>
      {inBall && <div className="pet-avatar__glass" aria-hidden="true" />}
    </div>
  );
}
