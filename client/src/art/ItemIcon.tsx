import { useCatalogLookup } from '../api/hooks.ts';
import { assetUrl, useManifest } from './manifest.ts';

export function ItemIcon({ itemId, size = 64 }: { itemId: string; size?: number }) {
  const { data: manifest } = useManifest();
  const catalog = useCatalogLookup();
  const art = manifest?.items[itemId];
  const name = catalog?.item(itemId)?.name ?? itemId;

  if (!art) {
    // No art yet: a friendly placeholder with the item's initials.
    const initials = name
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2);
    return (
      <span className="item-icon item-icon--missing" style={{ width: size, height: size }} title={name}>
        {initials}
      </span>
    );
  }
  return (
    <img className="item-icon" src={assetUrl(art.src)} alt={name} width={size} height={size} draggable={false} />
  );
}
