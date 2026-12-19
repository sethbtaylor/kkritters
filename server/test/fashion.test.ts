import type { RunwayTap } from '@kk/shared';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock } from '../src/lib/clock.ts';
import {
  FASHION_KEY,
  FashionShow,
  judgeOutfit,
  maxRunwayScore,
  payFashionShow,
  readOutfit,
  readTaps,
  scoreRunway,
} from '../src/services/fashion.ts';
import { createPlayer, getCoins, ledgerTotal } from './helpers.ts';

const amy = { id: 'a', displayName: 'Amy' };
const ben = { id: 'b', displayName: 'Ben' };
const pet = { speciesId: 'cat', colorId: 'ginger' };

const runway = () => getGameData().fashion.runway;
/** A walk with every move exactly on its beat (shifted by `off` ms). */
const perfectWalk = (off = 0): RunwayTap[] => {
  const r = runway();
  const beat = 60_000 / r.bpm;
  return r.steps.map((k, i) => ({ k, t: (r.leadBeats + i) * beat + off }));
};
/** The theme's own pieces, one per slot: a perfect look. */
const themeLook = (themeName: string) => {
  const { fashion, itemsById } = getGameData();
  const theme = fashion.themes.find((t) => t.name === themeName)!;
  const out: Record<string, string> = {};
  for (const id of theme.itemIds) {
    const item = itemsById.get(id)!;
    if ('slot' in item && !out[item.slot]) out[item.slot] = id;
  }
  return out;
};

describe('fashion show rules', () => {
  it('only takes clothes from the rack, each in its own slot', () => {
    const { itemsById } = getGameData();
    expect(readOutfit({ hat: 'clothing.acorn_cap', shoes: 'clothing.snow_boots' }, itemsById)).toEqual({ hat: 'clothing.acorn_cap', shoes: 'clothing.snow_boots' });
    expect(readOutfit({ hat: null }, itemsById)).toEqual({});
    expect(readOutfit({ hat: 'clothing.snow_boots' }, itemsById)).toMatch(/rack/);
    expect(readOutfit({ hat: 'food.apple' }, itemsById)).toMatch(/rack/);
    expect(readOutfit({ tail: 'clothing.acorn_cap' }, itemsById)).toMatch(/tangled/);
    expect(readOutfit('hat', itemsById)).toMatch(/tangled/);
  });

  it('checks the runway taps', () => {
    expect(readTaps(perfectWalk(), runway())).toHaveLength(runway().steps.length);
    expect(readTaps([{ k: 'X', t: 10 }], runway())).toMatch(/scrambled/);
    expect(readTaps([{ k: 'L', t: 500 }, { k: 'R', t: 100 }], runway())).toMatch(/scrambled/);
    expect(readTaps(Array(runway().steps.length * 3 + 1).fill({ k: 'L', t: 1 }), runway())).toMatch(/scrambled/);
    expect(readTaps({}, runway())).toMatch(/scrambled/);
  });

  it('scores the runway walk by timing, the right foot, and no stumbles', () => {
    const r = runway();
    const best = maxRunwayScore(r);
    expect(scoreRunway(perfectWalk(), r)).toBe(best);
    // A little late is still perfect; later is only good (and no flawless bonus is lost for good hits).
    expect(scoreRunway(perfectWalk(r.perfectMs - 5), r)).toBe(best);
    const good = scoreRunway(perfectWalk(r.perfectMs + 20), r);
    expect(good).toBeLessThan(best);
    expect(good).toBeGreaterThan(0);
    // Way off the beat: nothing.
    expect(scoreRunway(perfectWalk(r.goodMs + 50).slice(0, 3), r)).toBe(0);
    expect(scoreRunway([], r)).toBe(0);
    // Wrong foot on the first step: that beat scores nothing and the bonus is gone.
    const wrong = perfectWalk();
    wrong[0] = { ...wrong[0]!, k: 'R' };
    expect(scoreRunway(wrong, r)).toBe(best - r.perfectPoints - r.flawlessBonus);
    // An extra key between beats is a stumble.
    const extra = [...perfectWalk()];
    extra.splice(1, 0, { k: 'L', t: extra[0]!.t + 300 });
    expect(scoreRunway(extra, r)).toBe(best - r.flawlessBonus - r.stumblePenalty);
  });

  it('judges a look against the theme', () => {
    const { fashion, itemsById } = getGameData();
    const theme = fashion.themes.find((t) => t.name === 'Snow Day')!;
    const j = fashion.judging;
    const perfect = judgeOutfit(themeLook('Snow Day'), theme, itemsById, j);
    expect(perfect.score).toBe(3 * j.onTheme + j.fullOutfit + j.perfectTheme);
    expect(perfect.comments[0]).toMatch(/perfect Snow Day/);
    expect(judgeOutfit({ hat: 'clothing.party_cone' }, theme, itemsById, j)).toEqual({ score: j.offTheme, comments: [expect.stringMatching(/not very Snow Day/)] });
    expect(judgeOutfit({}, theme, itemsById, j)).toEqual({ score: 0, comments: ['Where are the clothes?!'] });
  });
});

describe('a fashion show', () => {
  it('waits in the lobby, then NPC models fill the line-up', () => {
    const show = new FashionShow();
    const rules = getGameData().fashion;
    expect(show.join(amy, pet)).toEqual({ ok: true });
    expect(show.state(amy.id)).toMatchObject({ phase: 'lobby', joined: true, host: true, theme: null });
    expect(show.state(amy.id).endsAt).not.toBeNull();
    expect(show.tick()).toBe(false);
    clock.advance(rules.lobbySeconds * 1000 + 10);
    expect(show.tick()).toBe(true);
    const s = show.state(amy.id);
    expect(s.phase).toBe('dressing');
    expect(s.theme?.name).toEqual(expect.any(String));
    expect(s.models).toHaveLength(rules.models);
    expect(s.models.filter((m) => m.npc)).toHaveLength(rules.models - 1);
    // Other models' looks are a secret until the runway.
    expect(s.models.filter((m) => m.npc).every((m) => m.outfit === undefined)).toBe(true);
    // Too late to join this one.
    expect(show.join(ben, pet)).toMatchObject({ ok: false, message: expect.stringMatching(/next one/) });
  });

  it('only lets the first player start early, and an empty lobby stops waiting', () => {
    const show = new FashionShow();
    show.join(amy, pet);
    show.join(ben, pet);
    expect(show.start(ben.id)).toMatchObject({ ok: false });
    expect(show.leave(amy.id)).toEqual({ ok: true });
    expect(show.state(ben.id).host).toBe(true);
    expect(show.leave(ben.id)).toEqual({ ok: true });
    expect(show.state(ben.id).endsAt).toBeNull();
  });

  it('dresses, walks and ranks everyone; the best look and walk wins', () => {
    const show = new FashionShow();
    show.join(amy, pet);
    show.join(ben, pet);
    expect(show.start(amy.id)).toEqual({ ok: true });
    const theme = show.state(amy.id).theme!.name;
    expect(show.dress(amy.id, { hat: 'clothing.snow_boots' })).toMatchObject({ ok: false });
    expect(show.dress(amy.id, themeLook(theme))).toEqual({ ok: true });
    expect(show.state(amy.id).myOutfit).toEqual(themeLook(theme));
    expect(show.walk(amy.id, perfectWalk())).toMatchObject({ ok: false, message: expect.stringMatching(/closed/) });
    show.ready(amy.id);
    expect(show.state(amy.id).phase).toBe('dressing');
    expect(show.leave(amy.id)).toMatchObject({ ok: false });
    show.ready(ben.id);
    expect(show.state(amy.id).phase).toBe('runway');
    // Everyone's look is out now.
    expect(show.state(ben.id).models.every((m) => m.outfit)).toBe(true);

    expect(show.walk(amy.id, perfectWalk())).toEqual({ ok: true });
    expect(show.walk(amy.id, perfectWalk())).toMatchObject({ ok: false, message: expect.stringMatching(/already/) });
    expect(show.walk(ben.id, 'nope')).toMatchObject({ ok: false });
    expect(show.walk(ben.id, [])).toEqual({ ok: true });

    const s = show.state(amy.id);
    expect(s.phase).toBe('results');
    const me = s.models.find((m) => m.id === amy.id)!;
    expect(me.place).toBe(1);
    expect(me.total).toBe(me.outfitScore! + me.runwayScore!);
    expect(me.runwayScore).toBe(maxRunwayScore(runway()));
    expect(s.models.find((m) => m.id === ben.id)!.outfitScore).toBe(0);
    expect(show.takePayout()).toEqual({ showId: s.showId, players: expect.arrayContaining([{ userId: amy.id, place: 1 }]) });
    expect(show.takePayout()).toBeNull();

    // Results stay up, then it's back to the lobby with the same players waiting.
    clock.advance(getGameData().fashion.resultsSeconds * 1000 + 10);
    show.tick();
    expect(show.state(amy.id)).toMatchObject({ phase: 'lobby', joined: true, myOutfit: {} });
  });

  it('moves on when time runs out, even if nobody walks', () => {
    const show = new FashionShow();
    const rules = getGameData().fashion;
    show.join(amy, pet);
    show.start(amy.id);
    clock.advance(rules.dressSeconds * 1000 + 10);
    show.tick();
    expect(show.state(amy.id).phase).toBe('runway');
    clock.advance(rules.runwaySeconds * 1000 + 10);
    show.tick();
    const me = show.state(amy.id).models.find((m) => m.id === amy.id)!;
    expect(me).toMatchObject({ runwayScore: 0, comments: expect.arrayContaining(['Missed the runway!']) });
  });

  it('a full show starts right away', () => {
    const show = new FashionShow();
    const max = getGameData().fashion.maxPlayers;
    for (let i = 0; i < max; i++) show.join({ id: `p${i}`, displayName: `P${i}` }, pet);
    expect(show.phase).toBe('dressing');
  });
});

describe('fashion show coins', () => {
  it('pays by place, once per show, up to the daily cap', async () => {
    const { placeCoins, dailyCap } = getGameData().fashion;
    const a = await createPlayer();
    const b = await createPlayer();
    const before = [await getCoins(a.id), await getCoins(b.id)];
    const show = { showId: 's1', players: [{ userId: a.id, place: 1 }, { userId: b.id, place: 9 }] };
    const rewards = await payFashionShow(show);
    expect(rewards.get(a.id)).toMatchObject({ place: 1, earned: placeCoins[0], capped: false, coins: before[0]! + placeCoins[0]! });
    expect(rewards.get(b.id)).toMatchObject({ earned: placeCoins.at(-1) });
    expect((await payFashionShow(show)).size).toBe(0);
    expect(await getCoins(a.id)).toBe(before[0]! + placeCoins[0]!);

    let earned = placeCoins[0]!;
    for (let i = 2; earned < dailyCap; i++) {
      const r = (await payFashionShow({ showId: `s${i}`, players: [{ userId: a.id, place: 1 }] })).get(a.id)!;
      earned += r.earned;
      if (earned >= dailyCap) expect(r.capped || earned === dailyCap).toBe(true);
    }
    expect((await payFashionShow({ showId: 'last', players: [{ userId: a.id, place: 1 }] })).get(a.id)).toMatchObject({ earned: 0, capped: true });
    expect((await prisma.dailyCounter.findFirst({ where: { userId: a.id, key: FASHION_KEY } }))?.amount).toBe(dailyCap);
    expect(await ledgerTotal(a.id)).toBe(await getCoins(a.id));
  });
});
