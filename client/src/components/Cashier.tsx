// Talking to the shopkeeper at the counter: they chat, give tips, and can show you everything
// the shop sells in one place (every shelf, theme set and ride), so you don't have to walk to
// each shelf. Buying still goes through the same shelf cards and the server.
import { useMemo, useState } from 'react';
import type { Item } from '@kk/shared';
import { useCatalogLookup, type CatalogLookup } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import type { Place, Use } from '../town/places.ts';
import { RideCard } from './RideCard.tsx';
import { ShopShelf } from './ShopShelf.tsx';
import { ThemeShelf } from './ThemeShelf.tsx';

type ShelfUse = Extract<Use, { kind: 'shelf' }>;

/** What a shop shelf sells: buyable, not retired, not part of a theme set (those have their own display). */
export function shelfItemsOf(catalog: CatalogLookup, use: ShelfUse): Item[] {
  return catalog.items.filter(
    (i) =>
      i.category === use.category &&
      i.buyable &&
      !i.retired &&
      !catalog.themeOf(i.id) &&
      (!use.slot || (i.category === 'clothing' && i.slot === use.slot)),
  );
}

type Section =
  | { id: string; title: string; kind: 'shelf'; items: Item[] }
  | { id: string; title: string; kind: 'theme'; themeId: string }
  | { id: string; title: string; kind: 'rides'; rideIds: string[] };

/** Everything a place sells, one section per shelf, theme set, and (Ride Shop) the rides. */
export function placeSections(place: Place, catalog: CatalogLookup, rideIds: string[]): Section[] {
  const sections: Section[] = [];
  for (const f of place.fixtures) {
    if (f.use?.kind === 'shelf') sections.push({ id: f.id, title: f.use.title, kind: 'shelf', items: shelfItemsOf(catalog, f.use) });
    if (f.use?.kind === 'theme') {
      const pack = catalog.themes.find((t) => t.id === (f.use as Extract<Use, { kind: 'theme' }>).themeId);
      if (pack) sections.push({ id: f.id, title: pack.name, kind: 'theme', themeId: pack.id });
    }
  }
  if (rideIds.length) sections.push({ id: 'rides', title: 'Rides', kind: 'rides', rideIds });
  return sections;
}

interface Props {
  place: Place;
  line: string;
  tips: string[];
  rideIds: string[];
  petId: string;
}

export function Cashier({ place, line, tips, rideIds, petId }: Props) {
  const catalog = useCatalogLookup();
  const [said, setSaid] = useState<{ you: string; them: string }>({ you: '', them: line });
  const [tipIndex, setTipIndex] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const sections = useMemo(() => (catalog ? placeSections(place, catalog, rideIds) : []), [place, catalog, rideIds]);
  if (!catalog || !place.keeper) return null;
  const { keeper } = place;
  const colorId = catalog.speciesById(keeper.speciesId)?.colorIds?.[0] ?? catalog.colors[0]!.id;
  const name = keeper.name ?? 'the cashier';
  const sells = sections.length > 0;

  if (browsing) return <Browse sections={sections} petId={petId} onBack={() => setBrowsing(false)} />;

  return (
    <div className="cashier">
      <div className="cashier__talk">
        <PetAvatar speciesId={keeper.speciesId} colorId={colorId} pose="idle" size={110} />
        <div className="cashier__lines">
          {said.you && <p className="cashier__you">{said.you}</p>}
          <p className="cashier__them">
            <strong>{name}:</strong> {said.them}
          </p>
        </div>
      </div>
      <div className="cashier__options">
        {sells && (
          <button
            className="btn btn--sun"
            onClick={() => {
              setSaid({ you: 'Can I see everything you have?', them: 'Of course! Here it all is.' });
              setBrowsing(true);
            }}
          >
            Show me everything
          </button>
        )}
        {tips.length > 0 && (
          <button
            className="btn btn--sky"
            onClick={() => {
              setSaid({ you: 'Got any tips?', them: tips[tipIndex % tips.length]! });
              setTipIndex((i) => i + 1);
            }}
          >
            Any tips?
          </button>
        )}
        <button className="btn btn--plain" onClick={() => setSaid({ you: 'What is this place?', them: line })}>
          What is this place?
        </button>
      </div>
    </div>
  );
}

function Browse({ sections, petId, onBack }: { sections: Section[]; petId: string; onBack: () => void }) {
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const shown = tab === 'all' ? sections : sections.filter((s) => s.id === tab);
  const q = search.trim().toLowerCase();
  const match = (i: Item) => !q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);

  return (
    <div className="cashier-browse">
      <div className="cashier-browse__top">
        <button className="btn btn--plain btn--small" onClick={onBack}>
          Back to chatting
        </button>
        <input className="name-input cashier-browse__search" placeholder="Search this shop" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search this shop" />
      </div>
      {sections.length > 1 && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'all'} className={`tab ${tab === 'all' ? 'is-active' : ''}`} onClick={() => setTab('all')}>
            Everything
          </button>
          {sections.map((s) => (
            <button key={s.id} role="tab" aria-selected={tab === s.id} className={`tab ${tab === s.id ? 'is-active' : ''}`} onClick={() => setTab(s.id)}>
              {s.title}
            </button>
          ))}
        </div>
      )}
      {shown.map((s) => {
        if (s.kind === 'shelf') {
          const items = s.items.filter(match);
          if (q && !items.length) return null;
          return (
            <section key={s.id} className="cashier-browse__section">
              <h3>{s.title}</h3>
              <ShopShelf items={items} />
            </section>
          );
        }
        if (q) return null; // search only looks at shelf items
        return (
          <section key={s.id} className="cashier-browse__section">
            <h3>{s.title}</h3>
            {s.kind === 'theme' ? <ThemePack themeId={s.themeId} /> : <Rides rideIds={s.rideIds} petId={petId} />}
          </section>
        );
      })}
    </div>
  );
}

function ThemePack({ themeId }: { themeId: string }) {
  const catalog = useCatalogLookup();
  const pack = catalog?.themes.find((t) => t.id === themeId);
  return pack ? <ThemeShelf pack={pack} /> : null;
}

function Rides({ rideIds, petId }: { rideIds: string[]; petId: string }) {
  const catalog = useCatalogLookup();
  return (
    <div className="cashier-browse__rides">
      {rideIds.map((id) => (
        <article key={id} className="card">
          <h4>{catalog?.vehicle(id)?.name}</h4>
          <RideCard vehicleId={id} petId={petId} />
        </article>
      ))}
    </div>
  );
}
