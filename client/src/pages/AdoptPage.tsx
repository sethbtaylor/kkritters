import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { petNameSchema, type Species } from '@kk/shared';
import { useAdopt, useCatalogLookup, useMe, usePets } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BackIcon, DiceIcon } from '../components/Icons.tsx';
import { useToast } from '../components/Toast.tsx';
import { ErrorBox, Loading } from '../components/ui.tsx';
import { randomPetName } from '../lib/names.ts';

export function AdoptPage() {
  const catalog = useCatalogLookup();
  const pets = usePets();
  const isAdmin = !!useMe().data?.isAdmin;
  const adopt = useAdopt();
  const toast = useToast();
  const navigate = useNavigate();

  const [speciesId, setSpeciesId] = useState<string | null>(null);
  const [colorId, setColorId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  if (!catalog || pets.isLoading) return <Loading />;

  const petLimit = isAdmin ? Math.max(catalog.game.maxPetsPerAdmin, catalog.game.maxPetsPerUser) : catalog.game.maxPetsPerUser;
  if ((pets.data?.length ?? 0) >= petLimit) {
    return (
      <div className="card empty empty--big">
        <h2>Your home is full!</h2>
        <p>You can care for up to {petLimit} pets at a time.</p>
        <Link to="/house" className="btn btn--sun">
          Back home
        </Link>
      </div>
    );
  }

  const species = speciesId ? catalog.speciesById(speciesId) : undefined;
  const allowedColors = catalog.colors.filter((c) => !species?.colorIds || species.colorIds.includes(c.id));
  const activeColor = colorId && allowedColors.some((c) => c.id === colorId) ? colorId : allowedColors[0]?.id;

  // Breeds of the same animal (family "Dog") share one card; picking it shows the breeds.
  const families: { key: string; name: string; species: Species[] }[] = [];
  for (const s of catalog.species) {
    if (s.farmAnimal) continue;
    const key = s.family ?? s.id;
    let group = families.find((f) => f.key === key);
    if (!group) families.push((group = { key, name: s.family ?? s.name, species: [] }));
    group.species.push(s);
  }
  const openFamily = species ? families.find((f) => f.key === (species.family ?? species.id)) : undefined;
  const cardColor = (s: Species) =>
    colorId && (!s.colorIds || s.colorIds.includes(colorId)) ? colorId : (s.colorIds?.[0] ?? catalog.colors[0]!.id);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!species || !activeColor) return setProblem('Pick an animal first!');
    const parsed = petNameSchema.safeParse(name);
    if (!parsed.success) return setProblem(parsed.error.issues[0]?.message ?? 'Check the name');
    setProblem(null);
    adopt.mutate(
      { name: parsed.data, speciesId: species.id, colorId: activeColor },
      {
        onSuccess: (pet) => {
          toast(`Welcome home, ${pet.name}!`);
          navigate(`/pets/${pet.id}`);
        },
      },
    );
  };

  return (
    <form className="adopt" onSubmit={submit}>
      <Link to="/town/adoption" className="back-link">
        <BackIcon size={18} /> Back to the Adoption Center
      </Link>
      <section className="page-head">
        <h1>Adopt a pet</h1>
        <p>Every pet is one of a kind. Take your time!</p>
      </section>

      <div className="adopt__layout">
        <div className="adopt__steps">
          <section className="card">
            <h2 className="step-title">
              <span className="step-num">1</span> Pick an animal
            </h2>
            <div className="species-grid">
              {families.map((family) => {
                const isOpen = !!species && (species.family ?? species.id) === family.key;
                const shownSpecies = isOpen ? species : family.species[0]!;
                return (
                  <button
                    type="button"
                    key={family.key}
                    className={`species-card ${isOpen ? 'is-selected' : ''}`}
                    onClick={() => setSpeciesId(family.species[0]!.id)}
                    aria-pressed={isOpen}
                  >
                    <PetAvatar speciesId={shownSpecies.id} colorId={cardColor(shownSpecies)} size={92} />
                    <strong>{family.name}</strong>
                    {family.species.length > 1 && <small className="species-card__count">{family.species.length} breeds</small>}
                  </button>
                );
              })}
            </div>
            {openFamily && openFamily.species.length > 1 && (
              <div className="breeds">
                <h3 className="breeds__title">Pick a breed</h3>
                <div className="breeds__grid">
                  {openFamily.species.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      className={`breed-card ${s.id === speciesId ? 'is-selected' : ''}`}
                      onClick={() => setSpeciesId(s.id)}
                      aria-pressed={s.id === speciesId}
                    >
                      <PetAvatar speciesId={s.id} colorId={cardColor(s)} size={64} />
                      <span>{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {species && (
              <div className="species-blurb">
                <p>{species.description}</p>
                {species.funFact && (
                  <p className="species-blurb__fact">
                    <strong>Fun fact:</strong> {species.funFact}
                  </p>
                )}
              </div>
            )}
          </section>

          <section className={`card ${species ? '' : 'is-dim'}`}>
            <h2 className="step-title">
              <span className="step-num">2</span> Pick a color
            </h2>
            <div className="swatches">
              {allowedColors.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className={`swatch ${c.id === activeColor ? 'is-selected' : ''}`}
                  style={{ background: c.hex }}
                  onClick={() => setColorId(c.id)}
                  aria-label={c.name}
                  aria-pressed={c.id === activeColor}
                  title={c.name}
                />
              ))}
            </div>
          </section>

          <section className={`card ${species ? '' : 'is-dim'}`}>
            <h2 className="step-title">
              <span className="step-num">3</span> Give it a name
            </h2>
            <div className="name-row">
              <input
                className="name-input"
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
                placeholder="Type a name..."
                aria-label="Pet name"
              />
              <button type="button" className="btn btn--plain" onClick={() => setName(randomPetName())} title="Random name">
                <DiceIcon /> Random
              </button>
            </div>
          </section>
        </div>

        <aside className="card adopt__preview">
          {species && activeColor ? (
            <>
              <div className="speech">{name.trim() ? `Hi, I'm ${name.trim()}!` : 'Pick a name for me!'}</div>
              <PetAvatar speciesId={species.id} colorId={activeColor} mood="happy" size={220} bounceKey={`${species.id}-${activeColor}`} />
              <p className="adopt__summary">
                {catalog.color(activeColor)?.name} {species.name}
              </p>
            </>
          ) : (
            <div className="empty">
              <div className="empty__egg" aria-hidden>?</div>
              <p>Pick an animal to see it here.</p>
            </div>
          )}
          {(problem || adopt.error) && <ErrorBox error={problem ? new Error(problem) : adopt.error} />}
          <button className="btn btn--sun btn--big" disabled={!species || adopt.isPending}>
            {adopt.isPending ? 'Adopting...' : name.trim() ? `Adopt ${name.trim()}!` : 'Adopt!'}
          </button>
        </aside>
      </div>
    </form>
  );
}
