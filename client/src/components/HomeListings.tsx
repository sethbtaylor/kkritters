// The Real Estate Office desk: every home in homes.json, with its rooms and price. Buying a
// home moves you in; homes you own can be moved back into for free. Either way the furniture
// is packed into your bag, so it asks first.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Home } from '@kk/shared';
import { useCatalogLookup, useHouse, useMe, useMoveHome } from '../api/hooks.ts';
import { assetUrl, useManifest } from '../art/manifest.ts';
import { useToast } from './Toast.tsx';
import { Coins, ErrorBox, Loading } from './ui.tsx';

export function HomeListings() {
  const catalog = useCatalogLookup();
  const house = useHouse();
  const { data: me } = useMe();
  const { data: manifest } = useManifest();
  const move = useMoveHome();
  const toast = useToast();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!catalog || house.isLoading) return <Loading />;
  if (house.error || !house.data) return <ErrorBox error={house.error} />;
  const { homeId, ownedHomes } = house.data;
  const coins = me?.coins ?? 0;

  const choose = async (home: Home) => {
    const buy = !ownedHomes.includes(home.id);
    const question = buy
      ? `Buy the ${home.name} for ${home.price} Plinks and move in? Your furniture will be packed into your bag.`
      : `Move back to the ${home.name}? Your furniture will be packed into your bag.`;
    if (!window.confirm(question)) return;
    setBusyId(home.id);
    try {
      await move.mutateAsync({ homeId: home.id, buy });
      toast(`Welcome to the ${home.name}!`);
      navigate('/house');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="home-listings">
      {catalog.homes.map((home, _i, homes) => {
        const owned = ownedHomes.includes(home.id);
        const current = home.id === homeId;
        const affordable = coins >= home.price;
        const src = manifest?.ui[home.art]?.src;
        const roomNames = home.roomTypeIds.map((id) => catalog.roomType(id)?.name ?? id);
        return (
          <article className={`card home-listing ${current ? 'is-current' : ''}`} key={home.id}>
            {/* Drawn to the same scale as on the street, so bigger homes look bigger. */}
            <div className="home-listing__stage">
              {src && (
                <img
                  className="home-listing__preview"
                  src={assetUrl(src)}
                  alt=""
                  style={{ width: `${(home.streetWidth / Math.max(...homes.map((h) => h.streetWidth))) * 100}%` }}
                />
              )}
            </div>
            <h3>{home.name}</h3>
            <p>{home.description}</p>
            <p className="home-listing__rooms">
              <strong>{roomNames.length} rooms:</strong> {roomNames.join(', ')}
            </p>
            <button
              className={`btn btn--small ${current ? 'btn--mint' : 'btn--sun'}`}
              disabled={current || busyId !== null || (!owned && !affordable)}
              onClick={() => void choose(home)}
            >
              {busyId === home.id ? 'Moving…' : current ? 'You live here' : owned ? 'Move here' : <>Buy for <Coins amount={home.price} size={18} /></>}
            </button>
            {!owned && !affordable && <span className="muted">Play games in the Arcade to earn more!</span>}
          </article>
        );
      })}
    </div>
  );
}
