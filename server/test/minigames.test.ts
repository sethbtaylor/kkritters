import { describe, expect, it } from 'vitest';
import { kitchenOrder, type ArcadeMinigame, type KitchenMinigame, type SoccerMinigame, type TriviaMinigame } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, DAY_MS } from '../src/lib/clock.ts';
import { answerTrivia, finishGame, listGameProgress, startGame } from '../src/services/minigames.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData } from './helpers.ts';

const arcade = () => getGameData().minigames.find((g): g is ArcadeMinigame => g.kind === 'match3')!;
const trivia = () => getGameData().minigames.find((g): g is TriviaMinigame => g.kind === 'trivia')!;
const kitchen = () => getGameData().minigames.find((g): g is KitchenMinigame => g.kind === 'kitchen')!;
const soccer = () => getGameData().minigames.find((g): g is SoccerMinigame => g.kind === 'soccer')!;

/** Starts a round and fast-forwards so it has lasted `seconds`. */
async function playFor(userId: string, gameId: string, seconds: number) {
  const round = await startGame(userId, gameId);
  clock.advance(seconds * 1000);
  return round;
}

describe('arcade minigames', () => {
  it('pays coins for a plausible score and records it in the ledger', async () => {
    const player = await createPlayer();
    const game = arcade();
    const before = await getCoins(player.id);
    const round = await playFor(player.id, game.id, 60);

    const score = 1000;
    const result = await finishGame(player.id, game.id, round.sessionId, score);

    const expected = Math.min(Math.floor(score * game.coinsPerPoint), game.maxCoinsPerRound);
    expect(result.earned).toBe(expected);
    expect(result.coins).toBe(before + expected);
    expect(await ledgerTotal(player.id)).toBe(result.coins);
  });

  it('rejects impossible scores and rounds that were too short', async () => {
    const player = await createPlayer();
    const game = arcade();

    const fast = await playFor(player.id, game.id, game.minSeconds - 1);
    await expect(finishGame(player.id, game.id, fast.sessionId, 10)).rejects.toMatchObject({ code: 'too_fast' });

    const greedy = await playFor(player.id, game.id, 60);
    const impossible = Math.ceil(game.maxPointsPerSecond * 60 * 2);
    await expect(finishGame(player.id, game.id, greedy.sessionId, impossible)).rejects.toMatchObject({
      code: 'implausible_score',
    });
  });

  it('only pays once per round, even if finish is sent twice at the same time', async () => {
    const player = await createPlayer();
    const game = arcade();
    const before = await getCoins(player.id);
    const round = await playFor(player.id, game.id, 60);

    const results = await Promise.allSettled([
      finishGame(player.id, game.id, round.sessionId, 800),
      finishGame(player.id, game.id, round.sessionId, 800),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getCoins(player.id)).toBe(before + Math.floor(800 * game.coinsPerPoint));
  });

  it('stops paying at the daily cap, then resets the next day', async () => {
    // Midday in the reset timezone, so the test's simulated minutes never cross midnight.
    clock.setNow(new Date('2026-06-15T17:00:00Z'));
    const player = await createPlayer();
    patchGameData((data) => {
      const g = data.minigames.find((m) => m.kind === 'match3')!;
      Object.assign(g, { dailyCap: 50, maxCoinsPerRound: 40, coinsPerPoint: 1 });
    });
    const game = arcade();

    const r1 = await playFor(player.id, game.id, 60);
    expect((await finishGame(player.id, game.id, r1.sessionId, 40)).earned).toBe(40);
    const r2 = await playFor(player.id, game.id, 60);
    const capped = await finishGame(player.id, game.id, r2.sessionId, 40);
    expect(capped).toMatchObject({ earned: 10, earnedToday: 50, capped: true });
    const r3 = await playFor(player.id, game.id, 60);
    expect((await finishGame(player.id, game.id, r3.sessionId, 40)).earned).toBe(0);

    clock.advance(DAY_MS);
    const progress = await listGameProgress(player.id);
    expect(progress.games.find((g) => g.id === game.id)?.earnedToday).toBe(0);
    const r4 = await playFor(player.id, game.id, 60);
    expect((await finishGame(player.id, game.id, r4.sessionId, 40)).earned).toBe(40);
  });

  it("won't finish another player's round", async () => {
    const player = await createPlayer();
    const stranger = await createPlayer();
    const game = arcade();
    const round = await playFor(player.id, game.id, 60);
    await expect(finishGame(stranger.id, game.id, round.sessionId, 100)).rejects.toMatchObject({ status: 404 });
  });

  it('pays the pizza delivery game through the same generic scoring path', async () => {
    const player = await createPlayer();
    const game = getGameData().minigames.find((g): g is ArcadeMinigame => g.kind === 'delivery')!;
    expect(game.id).toBe('pizza_delivery');
    const before = await getCoins(player.id);
    const round = await playFor(player.id, game.id, game.minSeconds + 5);

    const score = 5;
    const result = await finishGame(player.id, game.id, round.sessionId, score);
    expect(result.earned).toBe(Math.min(Math.floor(score * game.coinsPerPoint), game.maxCoinsPerRound));
    expect(await getCoins(player.id)).toBe(before + result.earned);
  });

  it.each(['surf', 'snow'] as const)('pays the %s game through the generic scoring path and rejects impossible scores', async (kind) => {
    const player = await createPlayer();
    const game = getGameData().minigames.find((g): g is ArcadeMinigame => g.kind === kind)!;
    expect(game.inTown).toBe(false); // built, but not placed in the Arcade yet
    const before = await getCoins(player.id);

    const seconds = 60;
    const round = await playFor(player.id, game.id, seconds);
    const score = 900;
    const result = await finishGame(player.id, game.id, round.sessionId, score);
    expect(result.earned).toBe(Math.min(Math.floor(score * game.coinsPerPoint), game.maxCoinsPerRound));
    expect(await getCoins(player.id)).toBe(before + result.earned);

    const cheat = await playFor(player.id, game.id, 10);
    await expect(finishGame(player.id, game.id, cheat.sessionId, Math.ceil(game.maxPointsPerSecond * 10 * 3))).rejects.toThrow();
    expect(await ledgerTotal(player.id)).toBe(await getCoins(player.id));
  });
});

describe('trivia', () => {
  it('sends questions without answers and grades each answer on the server', async () => {
    const player = await createPlayer();
    const game = trivia();
    const round = await startGame(player.id, game.id);
    expect(round.questions).toHaveLength(game.questionsPerRound);
    expect(JSON.stringify(round.questions)).not.toMatch(/"answer"/);

    // Look up the real answers (the test can peek at the server's session).
    const session = await prisma.minigameSession.findUniqueOrThrow({ where: { id: round.sessionId } });
    const payload = JSON.parse(session.payload!) as { questions: { id: string; order: number[] }[] };
    const { triviaById } = getGameData();
    const rightChoice = (i: number) => payload.questions[i]!.order.indexOf(triviaById.get(payload.questions[i]!.id)!.answer);

    // Answer all right except the first.
    const first = await answerTrivia(player.id, game.id, round.sessionId, 0, (rightChoice(0) + 1) % 4);
    expect(first).toMatchObject({ correct: false, correctChoice: rightChoice(0) });
    for (let i = 1; i < game.questionsPerRound; i++) {
      expect((await answerTrivia(player.id, game.id, round.sessionId, i, rightChoice(i))).correct).toBe(true);
    }
    await expect(answerTrivia(player.id, game.id, round.sessionId, 1, rightChoice(1))).rejects.toMatchObject({
      code: 'already_answered',
    });

    const result = await finishGame(player.id, game.id, round.sessionId, undefined);
    expect(result.score).toBe(game.questionsPerRound - 1);
    expect(result.earned).toBe(Math.min(game.dailyCap, (game.questionsPerRound - 1) * game.coinsPerCorrect));
  });

  it('adds the perfect bonus when every answer is right', async () => {
    const player = await createPlayer();
    const game = trivia();
    const round = await startGame(player.id, game.id);
    const session = await prisma.minigameSession.findUniqueOrThrow({ where: { id: round.sessionId } });
    const payload = JSON.parse(session.payload!) as { questions: { id: string; order: number[] }[] };
    for (let i = 0; i < payload.questions.length; i++) {
      const q = payload.questions[i]!;
      await answerTrivia(player.id, game.id, round.sessionId, i, q.order.indexOf(getGameData().triviaById.get(q.id)!.answer));
    }
    const result = await finishGame(player.id, game.id, round.sessionId, undefined);
    expect(result.earned).toBe(
      Math.min(game.dailyCap, game.questionsPerRound * game.coinsPerCorrect + game.perfectBonus),
    );
  });
});

describe('soccer', () => {
  it('pays per goal plus a win or draw bonus, and nothing extra for a loss', async () => {
    const player = await createPlayer();
    const game = soccer();
    const before = await getCoins(player.id);

    const win = await playFor(player.id, game.id, game.matchSeconds);
    const won = await finishGame(player.id, game.id, win.sessionId, 3, 1);
    expect(won).toMatchObject({ score: 3, earned: Math.min(3 * game.coinsPerGoal + game.winBonus, game.maxCoinsPerRound) });

    const tie = await playFor(player.id, game.id, game.matchSeconds);
    expect((await finishGame(player.id, game.id, tie.sessionId, 1, 1)).earned).toBe(game.coinsPerGoal + game.drawBonus);

    const loss = await playFor(player.id, game.id, game.matchSeconds);
    expect((await finishGame(player.id, game.id, loss.sessionId, 1, 4)).earned).toBe(game.coinsPerGoal);

    const result = await getCoins(player.id);
    expect(result).toBe(before + won.earned + game.coinsPerGoal + game.drawBonus + game.coinsPerGoal);
    expect(await ledgerTotal(player.id)).toBe(result);
  });

  it('caps one match at maxCoinsPerRound', async () => {
    const player = await createPlayer();
    const game = soccer();
    const round = await playFor(player.id, game.id, game.matchSeconds);
    const goals = Math.floor((game.maxGoalsPerMinute * game.matchSeconds) / 60);
    expect((await finishGame(player.id, game.id, round.sessionId, goals, 0)).earned).toBe(game.maxCoinsPerRound);
  });

  it('rejects short matches, missing scores and impossible goal counts', async () => {
    const player = await createPlayer();
    const game = soccer();

    const short = await playFor(player.id, game.id, game.minSeconds - 1);
    await expect(finishGame(player.id, game.id, short.sessionId, 1, 0)).rejects.toMatchObject({ code: 'too_fast' });

    const missing = await playFor(player.id, game.id, game.matchSeconds);
    await expect(finishGame(player.id, game.id, missing.sessionId, 2, undefined)).rejects.toMatchObject({ code: 'invalid_score' });

    const greedy = await playFor(player.id, game.id, game.matchSeconds);
    const tooMany = Math.ceil((game.maxGoalsPerMinute * game.matchSeconds) / 60) + 1;
    await expect(finishGame(player.id, game.id, greedy.sessionId, tooMany, 0)).rejects.toMatchObject({
      code: 'implausible_score',
    });
  });
});

describe('shop shifts (kitchen games)', () => {
  /** The first `count` orders of a round, made exactly right (toppings in a shuffled order). */
  const madeRight = (game: KitchenMinigame, seed: number, count: number) =>
    Array.from({ length: count }, (_, i) => kitchenOrder(game, seed, i).flat().reverse());

  it('makes the same orders from the same seed, each one following its step rules', () => {
    const game = kitchen();
    for (let i = 0; i < 50; i++) {
      const order = kitchenOrder(game, 1234, i);
      expect(kitchenOrder(game, 1234, i)).toEqual(order);
      game.steps.forEach((step, k) => {
        const picked = order[k]!;
        if (step.pick === 'one') expect(picked).toHaveLength(1);
        else expect(picked.length).toBeGreaterThanOrEqual(step.min), expect(picked.length).toBeLessThanOrEqual(step.max);
        expect(new Set(picked).size).toBe(picked.length);
        for (const id of picked) expect(step.options.some((o) => o.id === id)).toBe(true);
      });
    }
  });

  it('pays only for orders made right, checked by the server', async () => {
    const player = await createPlayer();
    const game = kitchen();
    const before = await getCoins(player.id);
    const round = await playFor(player.id, game.id, 60);

    const served = madeRight(game, round.seed, 6);
    served[1] = [...served[1]!, 'not_on_the_menu'];
    served[3] = served[3]!.slice(1);
    const result = await finishGame(player.id, game.id, round.sessionId, 999, undefined, served);

    expect(result.score).toBe(4);
    expect(result.earned).toBe(Math.min(4 * game.coinsPerOrder, game.maxCoinsPerRound));
    expect(result.coins).toBe(before + result.earned);
    expect(await ledgerTotal(player.id)).toBe(result.coins);
  });

  it('pays pizzas served out of order and skips orders never served (null)', async () => {
    const player = await createPlayer();
    const game = getGameData().minigames.find((g): g is KitchenMinigame => g.kind === 'kitchen' && !!g.ovens)!;
    const round = await playFor(player.id, game.id, 90);
    const right = madeRight(game, round.seed, 4);
    // Customer 1 got nothing (burnt pizza), customer 2 a pizza nobody ordered.
    const served = [right[0]!, null, ['not_on_the_menu'], right[3]!];
    const result = await finishGame(player.id, game.id, round.sessionId, undefined, undefined, served);
    expect(result.score).toBe(2);
    expect(result.earned).toBe(2 * game.coinsPerOrder);
  });

  it('rejects shifts that are too short or have too many orders', async () => {
    const player = await createPlayer();
    const game = kitchen();

    const fast = await playFor(player.id, game.id, game.minSeconds - 1);
    await expect(finishGame(player.id, game.id, fast.sessionId, undefined, undefined, [])).rejects.toMatchObject({ code: 'too_fast' });

    const greedy = await playFor(player.id, game.id, 30);
    const tooMany = madeRight(game, greedy.seed, Math.ceil(game.maxOrdersPerMinute / 2) + 2);
    await expect(finishGame(player.id, game.id, greedy.sessionId, undefined, undefined, tooMany)).rejects.toMatchObject({
      code: 'implausible_score',
    });

    const empty = await playFor(player.id, game.id, 30);
    await expect(finishGame(player.id, game.id, empty.sessionId, undefined)).rejects.toMatchObject({ code: 'invalid_score' });
  });
});
