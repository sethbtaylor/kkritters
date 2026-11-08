import { SOCCER, type SoccerMinigame } from '@kk/shared';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock } from '../src/lib/clock.ts';
import { paySoccerMatch } from '../src/services/minigames.ts';
import type { PetLooks } from '../src/services/presence.ts';
import { AWAY_MS, CHALLENGE_MS, JOIN_MS, SoccerArena, type Payout, type Target } from '../src/services/soccerArena.ts';
import { SoccerSim } from '../src/services/soccerSim.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

const soccer = () => getGameData().minigamesById.get('pet_soccer') as SoccerMinigame;
const pet: PetLooks = { speciesId: 'cat', colorId: 'cream', outfit: {} };
const amy = { id: 'amy', displayName: 'Amy' };
const ben = { id: 'ben', displayName: 'Ben' };

/** Runs the sim for `seconds` in 30 steps a second. */
function run(sim: SoccerSim, seconds: number) {
  for (let i = 0; i < seconds * 30; i++) sim.step(1 / 30);
}

describe('soccer physics', () => {
  it('counts a goal for whoever attacks that goal and restarts from the middle', () => {
    const sim = new SoccerSim(60);
    run(sim, 3.1); // countdown
    expect(sim.phase).toBe('play');
    // Seat 0 attacks right: put the ball just in front of the right goal and kick it in.
    Object.assign(sim.ball, { x: SOCCER.PR - 60, y: SOCCER.CY - 60, vx: 0, vy: 0 });
    Object.assign(sim.pets[0], { x: SOCCER.PR - 100, y: SOCCER.CY - 60 });
    sim.kick(0, { x: SOCCER.PR + 30, y: SOCCER.CY - 60 });
    run(sim, 1);
    expect(sim.score).toEqual([1, 0]);
    expect(sim.scorer).toBe(0);
    run(sim, 2.5);
    expect(sim.phase).toBe('play');
    expect(sim.ball.x).toBeCloseTo(SOCCER.CX, 0);
  });

  it('only lets a pet kick when the ball is close, and ends after full time', () => {
    const sim = new SoccerSim(5);
    run(sim, 3.1);
    sim.kick(1, null); // seat 1 starts 120px from the ball: too far
    run(sim, 0.3);
    expect(Math.hypot(sim.ball.vx, sim.ball.vy)).toBe(0);
    sim.setInput(0, 50, 0); // longer than 1 is cut down, so no super speed
    run(sim, 1);
    expect(sim.state().pets[0]![0]).toBeLessThan(SOCCER.CX + 300);
    run(sim, 8);
    expect(sim.done).toBe(true);
    expect(sim.state().clock).toBe(0);
  });
});

/** An arena with a recording outbox and a fake payout. */
function arena() {
  const sent: { to: Target; event: string; args: unknown[] }[] = [];
  const paid: Parameters<Payout>[2][] = [];
  const pay: Payout = async (_game, _at, players) => {
    paid.push(players);
    return new Map(players.map((p) => [p.userId, { earned: p.left ? 0 : 10, coins: 100, earnedToday: 10, dailyCap: 200, capped: false }]));
  };
  const a = new SoccerArena((to, event, ...args) => sent.push({ to, event, args }), pay);
  const to = (target: string) =>
    sent.filter((m) => typeof m.to === 'object' && ('user' in m.to ? m.to.user : m.to.socket) === target);
  const last = (target: string, event: string) => to(target).filter((m) => m.event === event).at(-1)?.args;
  return { a, sent, paid, last };
}

/** Amy challenges Ben, he says yes, and both open the match. */
function startMatch() {
  const t = arena();
  const res = t.a.challenge(amy, ben);
  expect(res.ok).toBe(true);
  t.a.answer('ben', res.challengeId, true);
  const matchId = t.last('amy', 'soccer:matched')![0] as string;
  expect(t.last('ben', 'soccer:matched')![0]).toBe(matchId);
  expect(t.a.join('s-amy', amy, matchId, pet)).toEqual({ ok: true });
  expect(t.a.join('s-ben', ben, matchId, pet)).toEqual({ ok: true });
  return { ...t, matchId };
}

describe('soccer arena', () => {
  it('sends challenges, and closes them when declined or unanswered', () => {
    const t = arena();
    expect(t.a.challenge(amy, null)).toMatchObject({ ok: false });
    expect(t.a.challenge(amy, amy)).toMatchObject({ ok: false });
    const first = t.a.challenge(amy, ben);
    expect(t.last('ben', 'soccer:challenged')).toEqual([{ id: first.challengeId, from: amy }]);
    // Someone else can't answer it.
    t.a.answer('amy', first.challengeId, true);
    expect(t.a.matchOf('amy')).toBeNull();
    t.a.answer('ben', first.challengeId, false);
    expect(t.last('amy', 'soccer:challenge-closed')).toEqual([first.challengeId, 'Ben said no thanks.']);

    const second = t.a.challenge(amy, ben);
    clock.advance(CHALLENGE_MS + 1);
    t.a.tick(0.03);
    expect(t.last('amy', 'soccer:challenge-closed')).toEqual([second.challengeId, "Ben didn't answer."]);
    t.a.answer('ben', second.challengeId, true);
    expect(t.a.matchOf('ben')).toBeNull();
  });

  it('pairs the two players waiting at the gate', () => {
    const t = arena();
    expect(t.a.wait('s-amy', amy)).toEqual({ ok: true });
    expect(t.sent.at(-1)).toMatchObject({ to: 'all', event: 'soccer:queue', args: [[amy]] });
    t.a.wait('s-amy2', amy); // a second tab doesn't double up
    expect(t.a.matchOf('amy')).toBeNull();
    t.a.wait('s-ben', ben);
    expect(t.a.matchOf('amy')).not.toBeNull();
    expect(t.a.matchOf('amy')).toBe(t.a.matchOf('ben'));
    expect(t.sent.at(-1)).toMatchObject({ event: 'soccer:matched' });
  });

  it('flips nothing on the server: each player gets their own seat, and only their own inputs count', () => {
    const t = startMatch();
    expect(t.last('s-amy', 'soccer:match')![0]).toMatchObject({ seat: 0, started: true });
    expect(t.last('s-ben', 'soccer:match')![0]).toMatchObject({ seat: 1, started: true });
    for (let i = 0; i < 100; i++) t.a.tick(1 / 30); // past the countdown
    t.a.input('s-ben', -1, 0);
    t.a.input('s-nobody', 1, 0);
    const before = t.last('s-ben', 'soccer:state')![0] as { pets: number[][] };
    for (let i = 0; i < 10; i++) t.a.tick(1 / 30);
    const after = t.last('s-ben', 'soccer:state')![0] as { pets: number[][] };
    expect(after.pets[1]![0]).toBeLessThan(before.pets[1]![0]!);
    expect(after.pets[0]![0]).toBe(before.pets[0]![0]);
  });

  it('cancels a match nobody opens', () => {
    const t = arena();
    const res = t.a.challenge(amy, ben);
    t.a.answer('ben', res.challengeId, true);
    const matchId = t.last('amy', 'soccer:matched')![0];
    t.a.join('s-amy', amy, matchId, pet);
    clock.advance(JOIN_MS + 1);
    t.a.tick(0.03);
    expect(t.last('s-amy', 'soccer:end')![0]).toMatchObject({ reason: 'cancelled', earned: null });
    expect(t.paid).toEqual([]);
    expect(t.a.matchOf('amy')).toBeNull();
  });

  it('pauses while a player reconnects, and gives the win to the one who stayed', async () => {
    const t = startMatch();
    t.a.tick(1 / 30);
    t.a.socketGone('s-ben');
    expect((t.last('s-amy', 'soccer:match')![0] as { players: { here: boolean }[] }).players[1]!.here).toBe(false);
    const states = t.sent.filter((m) => m.event === 'soccer:state').length;
    t.a.tick(1 / 30);
    expect(t.sent.filter((m) => m.event === 'soccer:state').length).toBe(states);

    // Coming back in time carries on...
    t.a.join('s-ben2', ben, t.matchId, pet);
    t.a.tick(1 / 30);
    expect(t.last('s-ben2', 'soccer:state')).toBeDefined();
    // ...staying away too long loses.
    t.a.socketGone('s-ben2');
    clock.advance(AWAY_MS + 1);
    t.a.tick(1 / 30);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.paid[0]).toMatchObject([
      { userId: 'amy', left: false, wonByForfeit: true },
      { userId: 'ben', left: true, wonByForfeit: false },
    ]);
    expect(t.last('s-amy', 'soccer:end')![0]).toMatchObject({ reason: 'left', earned: 10 });
    expect(t.a.matchOf('ben')).toBeNull();
  });

  it('plays a whole match and pays both players', async () => {
    patchGameData((d) => ((d.minigamesById.get('pet_soccer') as SoccerMinigame).matchSeconds = 4));
    const t = startMatch();
    for (let i = 0; i < 30 * 10; i++) t.a.tick(1 / 30);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.paid).toHaveLength(1);
    expect(t.paid[0]!.every((p) => !p.left)).toBe(true);
    expect(t.last('s-amy', 'soccer:end')![0]).toMatchObject({ reason: 'full_time', earned: 10 });
    expect(t.last('s-ben', 'soccer:end')![0]).toMatchObject({ reason: 'full_time' });
  });

  it("won't start a second match for someone already playing", () => {
    const t = startMatch();
    const cara = { id: 'cara', displayName: 'Cara' };
    expect(t.a.challenge(cara, amy)).toMatchObject({ ok: false, message: expect.stringMatching(/already playing/) });
    expect(t.a.wait('s-amy', amy)).toMatchObject({ ok: false });
  });
});

describe('paying 2-player soccer', () => {
  it('pays goals plus the win bonus from the real score, nothing for leaving, within the daily cap', async () => {
    const game = soccer();
    const [a, b] = [await createPlayer(), await createPlayer()];
    const [coinsA, coinsB] = [await getCoins(a.id), await getCoins(b.id)];
    const paid = await paySoccerMatch(game.id, clock.now(), [
      { userId: a.id, scored: 3, conceded: 1, left: false },
      { userId: b.id, scored: 1, conceded: 3, left: false },
    ]);
    expect(paid.get(a.id)!.earned).toBe(Math.min(3 * game.coinsPerGoal + game.winBonus, game.maxCoinsPerRound));
    expect(paid.get(b.id)!.earned).toBe(game.coinsPerGoal);
    expect(await getCoins(a.id)).toBe(coinsA + paid.get(a.id)!.earned);
    expect(await getCoins(b.id)).toBe(coinsB + paid.get(b.id)!.earned);
    expect(await ledgerTotal(a.id)).toBe(await getCoins(a.id));
    expect(await prisma.minigameSession.count({ where: { userId: a.id, gameId: game.id, finishedAt: { not: null } } })).toBe(1);

    // Losing 0-2 when the other player walks off still wins; walking off pays nothing.
    const forfeit = await paySoccerMatch(game.id, clock.now(), [
      { userId: a.id, scored: 0, conceded: 2, left: false, wonByForfeit: true },
      { userId: b.id, scored: 2, conceded: 0, left: true },
    ]);
    expect(forfeit.get(a.id)!.earned).toBe(game.winBonus);
    expect(forfeit.get(b.id)!.earned).toBe(0);

    patchGameData((d) => ((d.minigamesById.get('pet_soccer') as SoccerMinigame).dailyCap = paid.get(a.id)!.earned + game.winBonus + 1));
    const capped = await paySoccerMatch(game.id, clock.now(), [{ userId: a.id, scored: 2, conceded: 0, left: false }]);
    expect(capped.get(a.id)).toMatchObject({ earned: 1, capped: true });
  });
});
