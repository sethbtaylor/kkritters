// The Fashion Show: a theme is announced, you dress your pet from the backstage rack (every
// outfit in the game, borrowed just for the show), then walk the runway to the beat. NPC models
// and anyone else who walked in compete too. The server (services/fashion.ts) runs the show,
// judges the looks and scores the walks.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CLOTHING_SLOTS, type ClothingSlot, type FashionModelDTO, type FashionOutfit, type FashionStateDTO, type RunwayTap } from '@kk/shared';
import { useCatalogLookup, useMe, usePets } from '../api/hooks.ts';
import { ItemIcon } from '../art/ItemIcon.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { BackIcon } from '../components/Icons.tsx';
import { Coins, Loading } from '../components/ui.tsx';
import { RunwayWalk } from '../games/fashion/RunwayWalk.tsx';
import { useFashionShow } from '../lib/fashion.ts';
import { formatCountdown } from '../lib/format.ts';
import { useCountdown } from '../lib/hooks.ts';
import { outsidePath, townMemory } from '../town/memory.ts';

const SLOT_NAME: Record<ClothingSlot, string> = { hat: 'Hats', shirt: 'Tops', shoes: 'Shoes' };
const PLACE = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
const MEDAL = ['🥇', '🥈', '🥉'];

function Timer({ state, label }: { state: FashionStateDTO; label: string }) {
  const left = useCountdown(state.endsAt, state.serverNow);
  if (!state.endsAt) return null;
  return (
    <span className={`fashion__timer ${left < 10_000 ? 'fashion__timer--soon' : ''}`}>
      {label} {formatCountdown(left)}
    </span>
  );
}

function ModelCard({ m, meId, size = 96, showReady }: { m: FashionModelDTO; meId?: string; size?: number; showReady?: string }) {
  return (
    <li className={`fashion-model ${m.id === meId ? 'is-me' : ''}`}>
      <PetAvatar speciesId={m.speciesId} colorId={m.colorId} outfit={m.outfit} pose="idle" size={size} />
      <b>
        {m.displayName}
        {m.id === meId && ' (you)'}
      </b>
      {m.npc && <small className="muted">model</small>}
      {showReady && m.ready && <span className="fashion-model__tag">{showReady}</span>}
    </li>
  );
}

export function FashionShowPage() {
  const show = useFashionShow();
  const pets = usePets();
  const catalog = useCatalogLookup();
  const meId = useMe().data?.id;
  const [petId, setPetId] = useState<string | null>(townMemory.petId);
  const [error, setError] = useState<string | null>(null);
  const [outfit, setOutfit] = useState<FashionOutfit>({});
  const [slot, setSlot] = useState<ClothingSlot>('hat');
  const { state, rules } = show;
  const phaseKey = `${state?.showId}:${state?.phase}`;
  useEffect(() => setError(null), [phaseKey]);
  // A new show: start from an empty outfit (the server's copy wins when it has one).
  useEffect(() => setOutfit(state?.myOutfit ?? {}), [state?.showId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rack = useMemo(() => {
    const bySlot: Record<ClothingSlot, { id: string; name: string }[]> = { hat: [], shirt: [], shoes: [] };
    for (const item of catalog?.items ?? []) if (item.category === 'clothing' && !item.retired) bySlot[item.slot].push({ id: item.id, name: item.name });
    return bySlot;
  }, [catalog]);

  const pet = pets.data?.find((p) => p.id === petId) ?? pets.data?.[0];
  const run = async (p: Promise<string | null>) => setError(await p);
  const onWalked = useCallback((taps: RunwayTap[]) => void show.walk(taps).then(setError), [show]);

  if (!state || !rules || !pets.data || !catalog) {
    return show.status === 'offline' ? <p className="card">The Fashion Show is not connected right now. Try again in a moment.</p> : <Loading label="Rolling out the runway..." />;
  }
  if (!pets.data.length) {
    return (
      <div className="card empty empty--big">
        <h2>Adopt a pet to walk the runway!</h2>
        <Link to="/adopt" className="btn btn--sun">
          Adopt a pet
        </Link>
      </div>
    );
  }

  const me = state.models.find((m) => m.id === meId);
  const wear = (id: string) => {
    const next = { ...outfit, [slot]: outfit[slot] === id ? undefined : id };
    setOutfit(next);
    void show.dress(next).then(setError);
  };

  let body;
  if (state.phase === 'lobby') {
    body = state.joined ? (
      <section className="card fashion__panel">
        <h2>Backstage</h2>
        <p>
          {state.endsAt ? <Timer state={state} label="The show starts in" /> : null} More models can walk in until then. NPC models fill any empty spots.
        </p>
        <ul className="fashion__lineup">
          {state.models.map((m) => (
            <ModelCard key={m.id} m={m} meId={meId} />
          ))}
        </ul>
        <div className="fashion__actions">
          {state.host && (
            <button className="btn btn--sun btn--big" onClick={() => run(show.act('fashion:start'))}>
              Start the show now
            </button>
          )}
          <button className="btn btn--plain" onClick={() => run(show.act('fashion:leave'))}>
            Leave the line
          </button>
        </div>
      </section>
    ) : (
      <section className="card fashion__panel fashion__intro">
        <h2>Strut your stuff!</h2>
        <p>
          Every show has a theme. Dress your pet from our backstage rack (borrow anything you like!), then walk the runway to the beat. The judges score your look and your walk. The most points wins!
        </p>
        <p className="muted">
          Prizes: {rules.placeCoins.map((c, i) => `${PLACE[i]} ${c}`).join(' · ')} coins (up to {rules.dailyCap} a day).
        </p>
        {pets.data.length > 1 && (
          <div className="town__pets" role="group" aria-label="Who's modeling?">
            {pets.data.map((p) => (
              <button key={p.id} className={`town__pet-pick ${p.id === pet?.id ? 'is-picked' : ''}`} aria-pressed={p.id === pet?.id} aria-label={p.name} title={p.name} onClick={() => setPetId(p.id)}>
                <PetAvatar speciesId={p.speciesId} colorId={p.colorId} outfit={p.outfit} pose="idle" size={44} />
              </button>
            ))}
          </div>
        )}
        <button className="btn btn--sun btn--big" onClick={() => pet && run(show.join(pet.id))}>
          Walk in with {pet?.name}
        </button>
      </section>
    );
  } else if (!state.joined) {
    body = (
      <section className="card fashion__panel">
        <h2>A show is on!</h2>
        <p>
          Today's theme is <b>{state.theme?.name}</b>. You can walk in the next show. <Timer state={state} label="This part ends in" />
        </p>
        <ul className="fashion__lineup">
          {state.models.map((m) => (
            <ModelCard key={m.id} m={m} meId={meId} />
          ))}
        </ul>
      </section>
    );
  } else if (state.phase === 'dressing') {
    const ready = !!me?.ready;
    body = (
      <section className="card fashion__panel">
        <div className="fashion__theme">
          <span className="fashion__theme-tag">Theme</span>
          <h2>{state.theme?.name}</h2>
          <p>{state.theme?.prompt}</p>
          <Timer state={state} label="Dressing time:" />
        </div>
        <div className="fashion__dress">
          <div className="fashion__mirror">
            <PetAvatar speciesId={me?.speciesId ?? pet!.speciesId} colorId={me?.colorId ?? pet!.colorId} outfit={outfit} pose="idle" size={200} />
            <button className="btn btn--sun btn--big" disabled={ready} onClick={() => run(show.act('fashion:ready'))}>
              {ready ? 'Ready! Waiting for the others...' : "I'm ready!"}
            </button>
          </div>
          <div className="fashion__rack">
            <div className="tabs" role="tablist">
              {CLOTHING_SLOTS.map((s) => (
                <button key={s} role="tab" aria-selected={slot === s} className={`tab ${slot === s ? 'is-active' : ''}`} onClick={() => setSlot(s)}>
                  {SLOT_NAME[s]}
                </button>
              ))}
            </div>
            <div className="fashion__items">
              {rack[slot].map((item) => (
                <button
                  key={item.id}
                  className={`fashion__item ${outfit[slot] === item.id ? 'is-worn' : ''}`}
                  disabled={ready}
                  aria-pressed={outfit[slot] === item.id}
                  title={item.name}
                  onClick={() => wear(item.id)}
                >
                  <ItemIcon itemId={item.id} size={56} />
                  <small>{item.name}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
        <ul className="fashion__lineup fashion__lineup--small">
          {state.models.map((m) => (
            <ModelCard key={m.id} m={m} meId={meId} size={56} showReady="ready" />
          ))}
        </ul>
      </section>
    );
  } else if (state.phase === 'runway') {
    body = (
      <section className="card fashion__panel">
        <div className="fashion__theme fashion__theme--slim">
          <h2>{state.theme?.name}: the runway!</h2>
          <Timer state={state} label="Runway closes in" />
        </div>
        {state.myWalkDone ? (
          <>
            <p className="fashion__wait">Fabulous! Waiting for the other models to finish their walk...</p>
            <ul className="fashion__lineup">
              {state.models.map((m) => (
                <ModelCard key={m.id} m={m} meId={meId} showReady="walked" />
              ))}
            </ul>
          </>
        ) : (
          <RunwayWalk key={state.showId} rules={rules} look={{ speciesId: me?.speciesId ?? pet!.speciesId, colorId: me?.colorId ?? pet!.colorId, outfit: me?.outfit ?? outfit }} onDone={onWalked} />
        )}
      </section>
    );
  } else {
    const reward = state.myReward;
    body = (
      <section className="card fashion__panel">
        <div className="fashion__theme fashion__theme--slim">
          <h2>And the winner is...</h2>
          <p>
            Theme: <b>{state.theme?.name}</b>
          </p>
        </div>
        {reward && (
          <p className="fashion__reward">
            You came {PLACE[reward.place - 1] ?? `#${reward.place}`}!{' '}
            {reward.earned > 0 ? (
              <>
                You earned <Coins amount={reward.earned} size={24} />
              </>
            ) : (
              "You've reached today's coin limit here, but what a show!"
            )}
          </p>
        )}
        <ol className="fashion__results">
          {state.models.map((m) => (
            <li key={m.id} className={`fashion-result ${m.id === meId ? 'is-me' : ''} ${m.place === 1 ? 'is-winner' : ''}`}>
              <span className="fashion-result__place">{MEDAL[(m.place ?? 9) - 1] ?? PLACE[(m.place ?? 1) - 1]}</span>
              <PetAvatar speciesId={m.speciesId} colorId={m.colorId} outfit={m.outfit} pose={m.place === 1 ? 'hop' : 'idle'} size={m.place === 1 ? 120 : 90} />
              <div className="fashion-result__info">
                <b>
                  {m.displayName}
                  {m.id === meId && ' (you)'}
                </b>
                <span>
                  Look {m.outfitScore} + Walk {m.runwayScore} = <b>{m.total}</b>
                </span>
                {m.comments?.map((c) => (
                  <q key={c}>{c}</q>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p className="muted">
          <Timer state={state} label="Next show in" />
        </p>
      </section>
    );
  }

  return (
    <div className="fashion">
      <section className="page-head">
        <div>
          <Link to={outsidePath()} className="back-link">
            <BackIcon size={18} /> Back outside
          </Link>
          <h1>Fashion Show</h1>
        </div>
      </section>
      {error && (
        <p className="easel__problem" role="alert">
          {error}
        </p>
      )}
      {body}
    </div>
  );
}
