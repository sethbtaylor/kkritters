import type { AddressInfo } from 'node:net';
import { createServer, type Server as HttpServer } from 'node:http';
import type { PaintGalleryDTO, PaintResult, PaintStateDTO } from '@kk/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock } from '../src/lib/clock.ts';
import { attachChat } from '../src/realtime.ts';
import { PAINTING_KEY, PaintStudio, payPaintingRound, readStroke } from '../src/services/painting.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

const amy = { id: 'a', displayName: 'Amy' };
const ben = { id: 'b', displayName: 'Ben' };
const cat = { id: 'c', displayName: 'Cat' };
const dot = { id: 'd', displayName: 'Dot' };
const eli = { id: 'e', displayName: 'Eli' };

const line = (c = 1) => ({ c, s: 0, p: [10, 10, 50, 60] });

function paintSome(studio: PaintStudio, userId: string, strokes: number) {
  for (let i = 0; i < strokes; i++) {
    expect(studio.stroke(userId, line())).toEqual({ ok: true });
    clock.advance(100);
  }
}

/** A studio with these people already painting. */
function started(...people: { id: string; displayName: string }[]) {
  const studio = new PaintStudio();
  for (const p of people) expect(studio.join(p).ok).toBe(true);
  expect(studio.start(people[0]!.id)).toEqual({ ok: true });
  return studio;
}

/** The id of this painter's painting in the gallery. */
const entryOf = (studio: PaintStudio, ownerId: string) => studio.state(ownerId).entries.find((e) => e.mine)!.id;

describe('easel rules', () => {
  it('checks every brush stroke', () => {
    const rules = getGameData().painting;
    expect(readStroke(line(), rules)).toEqual(line());
    expect(readStroke({ ...line(), extra: 'x' }, rules)).toEqual(line());
    expect(readStroke(null, rules)).toEqual(expect.any(String));
    expect(readStroke({ ...line(), c: rules.palette.length }, rules)).toMatch(/paints/);
    expect(readStroke({ ...line(), s: -1 }, rules)).toMatch(/brushes/);
    expect(readStroke({ ...line(), p: [1, 2, 3] }, rules)).toMatch(/broken/);
    expect(readStroke({ ...line(), p: [1, 2.5] }, rules)).toMatch(/canvas/);
    expect(readStroke({ ...line(), p: [rules.canvasWidth + 1, 0] }, rules)).toMatch(/canvas/);
    expect(readStroke({ ...line(), p: Array(rules.maxPointsPerStroke * 2 + 2).fill(1) }, rules)).toMatch(/broken/);
  });

  it('lets 2-4 painters in, and only the host can start once there are 2', () => {
    const studio = new PaintStudio();
    expect(studio.join(amy).ok).toBe(true);
    expect(studio.start(amy.id)).toMatchObject({ ok: false, message: expect.stringMatching(/at least 2/) });
    for (const p of [ben, cat, dot]) expect(studio.join(p).ok).toBe(true);
    expect(studio.join(eli)).toMatchObject({ ok: false, message: expect.stringMatching(/full/) });
    expect(studio.start(ben.id)).toMatchObject({ ok: false });
    // The host leaves: the next painter takes over.
    expect(studio.leave(amy.id).ok).toBe(true);
    expect(studio.state(ben.id).players.find((p) => p.host)?.id).toBe(ben.id);
    expect(studio.start(ben.id)).toEqual({ ok: true });

    const state = studio.state(ben.id);
    expect(state).toMatchObject({ phase: 'painting', joined: true, myStrokes: [] });
    expect(getGameData().painting.prompts).toContain(state.prompt);
    expect(studio.join(eli)).toMatchObject({ ok: false, message: expect.stringMatching(/round is going/) });
    expect(studio.leave(ben.id)).toMatchObject({ ok: false });
  });

  it('keeps strokes, undo and clear per painter, with limits', () => {
    patchGameData((d) => {
      d.painting.maxStrokes = 3;
      d.painting.minStrokeGapMs = 50;
    });
    const studio = started(amy, ben);
    expect(studio.stroke(cat.id, line())).toMatchObject({ ok: false });
    expect(studio.stroke(amy.id, line(2)).ok).toBe(true);
    expect(studio.stroke(amy.id, line(3))).toMatchObject({ ok: false, message: expect.stringMatching(/slow down/) });
    clock.advance(100);
    paintSome(studio, amy.id, 2);
    expect(studio.stroke(amy.id, line())).toMatchObject({ ok: false, message: expect.stringMatching(/full/) });
    expect(studio.undo(amy.id).ok).toBe(true);
    expect(studio.state(amy.id).myStrokes).toHaveLength(2);
    expect(studio.state(ben.id).myStrokes).toEqual([]);
    expect(studio.clear(amy.id).ok).toBe(true);
    expect(studio.state(amy.id).myStrokes).toEqual([]);
  });

  it('runs a round: paint, vote (not for yourself), and the most votes win', () => {
    const studio = started(amy, ben, cat);
    paintSome(studio, amy.id, 3);
    paintSome(studio, ben.id, 3);
    paintSome(studio, cat.id, 1);
    expect(studio.gallery()).toBeNull(); // nobody sees paintings before voting

    // Everyone presses done: voting starts early.
    for (const p of [amy, ben]) studio.done(p.id);
    expect(studio.phase).toBe('painting');
    expect(studio.stroke(amy.id, line())).toMatchObject({ ok: false });
    studio.done(cat.id);
    expect(studio.phase).toBe('voting');
    expect(studio.gallery()?.paintings).toHaveLength(3);
    expect(studio.state(amy.id).entries.every((e) => e.artist === undefined)).toBe(true);

    const amys = entryOf(studio, amy.id);
    const bens = entryOf(studio, ben.id);
    expect(studio.vote(amy.id, amys)).toMatchObject({ ok: false, message: expect.stringMatching(/own/) });
    expect(studio.vote(amy.id, 'nope')).toMatchObject({ ok: false });
    expect(studio.vote(dot.id, bens)).toMatchObject({ ok: false });
    expect(studio.vote(amy.id, bens).ok).toBe(true);
    expect(studio.vote(cat.id, bens).ok).toBe(true);
    expect(studio.phase).toBe('voting');
    expect(studio.vote(ben.id, amys).ok).toBe(true);

    // Everyone voted: results right away.
    expect(studio.phase).toBe('results');
    const results = studio.state(amy.id).entries;
    expect(results.find((e) => e.id === bens)).toMatchObject({ artist: 'Ben', votes: 2, winner: true });
    expect(results.find((e) => e.id === amys)).toMatchObject({ artist: 'Amy', votes: 1, winner: false });
    expect(studio.takePayout()?.players).toEqual([
      { userId: amy.id, strokes: 3, winner: false },
      { userId: ben.id, strokes: 3, winner: true },
      { userId: cat.id, strokes: 1, winner: false },
    ]);
    expect(studio.takePayout()).toBeNull();

    // After the results, everyone still here is back in the lobby for another go.
    studio.isOnline = (id) => id !== cat.id;
    clock.advance(getGameData().painting.resultsSeconds * 1000);
    expect(studio.tick()).toBe(true);
    expect(studio.state(amy.id)).toMatchObject({ phase: 'lobby', entries: [], prompt: null });
    expect(studio.state(amy.id).players.map((p) => p.id)).toEqual([amy.id, ben.id]);
  });

  it('ties share the win, and the timers move things along', () => {
    const studio = started(amy, ben);
    paintSome(studio, amy.id, 1);
    paintSome(studio, ben.id, 1);
    const { paintSeconds, voteSeconds } = getGameData().painting;
    expect(studio.tick()).toBe(false);
    clock.advance(paintSeconds * 1000);
    expect(studio.tick()).toBe(true);
    expect(studio.phase).toBe('voting');
    studio.vote(amy.id, entryOf(studio, ben.id));
    clock.advance(voteSeconds * 1000);
    studio.tick();
    expect(studio.phase).toBe('results');
    // Ben didn't vote, so Ben wins alone with 1 vote.
    expect(studio.takePayout()?.players.map((p) => p.winner)).toEqual([false, true]);

    const tie = started(amy, ben);
    paintSome(tie, amy.id, 1);
    paintSome(tie, ben.id, 1);
    tie.done(amy.id);
    tie.done(ben.id);
    tie.vote(amy.id, entryOf(tie, ben.id));
    tie.vote(ben.id, entryOf(tie, amy.id));
    expect(tie.takePayout()?.players.map((p) => p.winner)).toEqual([true, true]);
  });

  it('skips voting when fewer than 2 paintings were made', () => {
    const studio = started(amy, ben);
    paintSome(studio, amy.id, 4);
    studio.done(amy.id);
    studio.done(ben.id);
    expect(studio.phase).toBe('results');
    expect(studio.state(ben.id).note).toMatch(/only one painting/i);
    expect(studio.takePayout()?.players.every((p) => !p.winner)).toBe(true);
  });
});

describe('easel coins', () => {
  it('pays painters and winners once, up to the daily cap', async () => {
    patchGameData((d) => {
      d.painting.coinsForPainting = 10;
      d.painting.winnerBonus = 15;
      d.painting.minStrokesForReward = 3;
      d.painting.dailyCap = 30;
    });
    const a = await createPlayer();
    const b = await createPlayer();
    const c = await createPlayer();
    const before = await Promise.all([a, b, c].map((p) => getCoins(p.id)));
    const round = {
      roundId: 'r1',
      players: [
        { userId: a.id, strokes: 3, winner: true },
        { userId: b.id, strokes: 5, winner: false },
        { userId: c.id, strokes: 2, winner: false }, // too little painting for coins
      ],
    };
    const rewards = await payPaintingRound(round);
    expect(rewards.get(a.id)).toMatchObject({ earned: 25, capped: false, coins: before[0]! + 25 });
    expect(rewards.get(b.id)).toMatchObject({ earned: 10, capped: false });
    expect(rewards.has(c.id)).toBe(false);

    // The same round again pays nothing.
    expect((await payPaintingRound(round)).size).toBe(0);
    expect(await getCoins(a.id)).toBe(before[0]! + 25);

    // Next round: Amy only has 5 left today.
    const next = await payPaintingRound({ roundId: 'r2', players: [{ userId: a.id, strokes: 3, winner: true }] });
    expect(next.get(a.id)).toMatchObject({ earned: 5, capped: true });
    const counter = await prisma.dailyCounter.findFirst({ where: { userId: a.id, key: PAINTING_KEY } });
    expect(counter?.amount).toBe(30);
    expect(await ledgerTotal(a.id)).toBe(await getCoins(a.id));
  });
});

describe('easel over sockets', () => {
  let http: HttpServer | undefined;
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.disconnect();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
    http = undefined;
  });

  it('plays a whole round and pays the coins', async () => {
    patchGameData((d) => (d.painting.minStrokeGapMs = 0));
    http = createServer(createApp({ authRateLimit: false }));
    const studio = new PaintStudio();
    attachChat(http, undefined, studio);
    await new Promise<void>((resolve) => http!.listen(0, resolve));
    const url = `http://localhost:${(http.address() as AddressInfo).port}/paint`;

    const open = async (token: string) => {
      const s = connect(url, { transports: ['websocket'], extraHeaders: { cookie: `kk_sid=${token}` }, reconnection: false, forceNew: true });
      sockets.push(s);
      const states: PaintStateDTO[] = [];
      const galleries: PaintGalleryDTO[] = [];
      s.on('paint:state', (st) => states.push(st));
      s.on('paint:gallery', (g) => galleries.push(g));
      await new Promise((resolve) => s.once('paint:state', resolve));
      return { s, states, galleries, ask: (event: string, ...args: unknown[]) => s.emitWithAck(event, ...args) as Promise<PaintResult> };
    };

    const p1 = await createPlayer('amy');
    const p2 = await createPlayer('ben');
    const a = await open(p1.token);
    const b = await open(p2.token);
    expect(await a.ask('paint:join')).toEqual({ ok: true });
    expect(await b.ask('paint:join')).toEqual({ ok: true });
    expect(await a.ask('paint:start')).toEqual({ ok: true });
    for (const p of [a, b]) for (let i = 0; i < 3; i++) expect(await p.ask('paint:stroke', line())).toEqual({ ok: true });
    expect(await a.ask('paint:stroke', { c: 99, s: 0, p: [1, 1] })).toMatchObject({ ok: false });
    expect(await a.ask('paint:done')).toEqual({ ok: true });
    expect(await b.ask('paint:done')).toEqual({ ok: true });

    await expect.poll(() => b.galleries.length).toBe(1);
    const bensView = b.states.at(-1)!;
    expect(bensView.phase).toBe('voting');
    const amys = bensView.entries.find((e) => !e.mine)!.id;
    const bens = bensView.entries.find((e) => e.mine)!.id;
    expect(await b.ask('paint:vote', amys)).toEqual({ ok: true });
    expect(await a.ask('paint:vote', bens)).toEqual({ ok: true });

    // Both got a vote: a tie, so both win.
    await expect.poll(() => a.states.at(-1)?.myReward?.earned).toBe(25);
    expect(a.states.at(-1)).toMatchObject({ phase: 'results' });
    await expect.poll(() => b.states.at(-1)?.myReward?.earned).toBe(25);
  });
});
