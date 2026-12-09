// Minigames run in the browser, so the server can't see the gameplay. It protects the
// economy by: starting every round itself, rejecting impossible scores and timings,
// grading trivia itself (answers never leave the server early), paying only once per
// round, and capping how much each game can pay per day.
import { randomInt } from 'node:crypto';
import {
  countRightOrders,
  type ArcadeMinigame,
  type FinishGameResponse,
  type GamesDTO,
  type KitchenMinigame,
  type Minigame,
  type SoccerMinigame,
  type StartGameResponse,
  type TriviaAnswerResponse,
  type TriviaMinigame,
} from '@kk/shared';
import { prisma, type Tx } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { bumpChallengeCounter, checkChallenges } from './challenges.ts';
import { credit } from './wallet.ts';

/** Extra seconds allowed past maxSeconds for slow networks and end-of-round animations. */
const GRACE_SECONDS = 30;

interface TriviaPayload {
  questions: { id: string; order: number[] }[];
  /** Answer given for each question, as an index into the original choices; null = not yet. */
  answers: (number | null)[];
}

const counterKey = (gameId: string) => `minigame:${gameId}`;
const today = () => dayKey(clock.now(), getGameData().config.dailyResetTimezone);

function findGame(gameId: string): Minigame {
  const game = getGameData().minigamesById.get(gameId);
  if (!game) throw notFound("That game doesn't exist.");
  return game;
}

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export async function listGameProgress(userId: string): Promise<GamesDTO> {
  const counters = await prisma.dailyCounter.findMany({ where: { userId, dayKey: today() } });
  const earned = new Map(counters.map((c) => [c.key, c.amount]));
  return {
    games: getGameData().minigames.map((g) => ({
      id: g.id,
      earnedToday: earned.get(counterKey(g.id)) ?? 0,
      dailyCap: g.dailyCap,
    })),
  };
}

export async function startGame(userId: string, gameId: string): Promise<StartGameResponse> {
  const game = findGame(gameId);
  const seed = randomInt(2 ** 31 - 1);
  const startedAt = clock.now();

  if (game.kind !== 'trivia') {
    const session = await prisma.minigameSession.create({ data: { userId, gameId, seed, startedAt } });
    return { sessionId: session.id, seed };
  }

  const { trivia } = getGameData();
  const picked = shuffled(trivia).slice(0, game.questionsPerRound);
  const payload: TriviaPayload = {
    questions: picked.map((q) => ({ id: q.id, order: shuffled(q.choices.map((_, i) => i)) })),
    answers: picked.map(() => null),
  };
  const session = await prisma.minigameSession.create({
    data: { userId, gameId, seed, startedAt, payload: JSON.stringify(payload) },
  });
  return {
    sessionId: session.id,
    seed,
    questions: picked.map((q, i) => ({
      question: q.question,
      choices: payload.questions[i]!.order.map((original) => q.choices[original]!),
    })),
  };
}

async function openSession(tx: Tx, userId: string, gameId: string, sessionId: string) {
  const session = await tx.minigameSession.findFirst({ where: { id: sessionId, userId, gameId } });
  if (!session) throw notFound("That game round doesn't exist.");
  if (session.finishedAt) throw conflict('That round is already over.', 'already_finished');
  return session;
}

/** Checks one trivia answer right away so the player gets instant feedback. */
export async function answerTrivia(
  userId: string,
  gameId: string,
  sessionId: string,
  index: number,
  choice: number,
): Promise<TriviaAnswerResponse> {
  const game = findGame(gameId);
  if (game.kind !== 'trivia') throw badRequest("That game doesn't have questions.");

  return prisma.$transaction(async (tx) => {
    const session = await openSession(tx, userId, gameId, sessionId);
    const payload = JSON.parse(session.payload ?? '{}') as TriviaPayload;
    const asked = payload.questions[index];
    if (!asked) throw badRequest("That question isn't part of this round.");
    if (payload.answers[index] !== null) throw conflict('You already answered that one!', 'already_answered');
    const question = getGameData().triviaById.get(asked.id);
    if (!question) throw notFound('That question was removed.');

    // `choice` is a position in the shuffled list the player saw; -1 means time ran out.
    const original = choice >= 0 && choice < asked.order.length ? asked.order[choice]! : -1;
    payload.answers[index] = original;
    await tx.minigameSession.update({ where: { id: session.id }, data: { payload: JSON.stringify(payload) } });

    return {
      correct: original === question.answer,
      correctChoice: asked.order.indexOf(question.answer),
      fact: question.fact,
    };
  });
}

/** Ends a round and pays out. Every round can pay at most once. */
export async function finishGame(
  userId: string,
  gameId: string,
  sessionId: string,
  score: number | undefined,
  conceded?: number,
  served?: (string[] | null)[],
): Promise<FinishGameResponse> {
  const game = findGame(gameId);

  return prisma.$transaction(async (tx) => {
    const session = await openSession(tx, userId, gameId, sessionId);
    const now = clock.now();
    const elapsedSeconds = (now.getTime() - session.startedAt.getTime()) / 1000;
    if (elapsedSeconds > game.maxSeconds + GRACE_SECONDS) {
      throw badRequest('That round took too long and expired. Start a new one!', 'expired');
    }

    let finalScore: number;
    let reward: number;
    if (game.kind === 'trivia') {
      ({ finalScore, reward } = scoreTrivia(game, session.payload));
    } else if (game.kind === 'soccer') {
      ({ finalScore, reward } = scoreSoccer(game, score, conceded, elapsedSeconds));
    } else if (game.kind === 'kitchen') {
      ({ finalScore, reward } = scoreKitchen(game, session.seed, served, elapsedSeconds));
    } else {
      finalScore = checkArcadeScore(game, score, elapsedSeconds);
      reward = Math.min(Math.floor(finalScore * game.coinsPerPoint), game.maxCoinsPerRound);
    }

    // Claim the round first: if two finish requests race, only one gets past this.
    const { count } = await tx.minigameSession.updateMany({
      where: { id: session.id, finishedAt: null },
      data: { finishedAt: now, score: finalScore },
    });
    if (count === 0) throw conflict('That round is already over.', 'already_finished');

    // Playing counts toward a challenge even on a round that earns nothing.
    await bumpChallengeCounter(tx, userId, 'challenge:rounds_played');
    await bumpChallengeCounter(tx, userId, `challenge:game:${game.id}`);
    const result = { ...(await payRound(tx, userId, game, session.id, reward)), score: finalScore };
    await checkChallenges(tx, userId);
    return result;
  });
}

/** Pays a finished round, up to what's left of the game's daily cap. */
async function payRound(tx: Tx, userId: string, game: Minigame, sessionId: string, reward: number) {
  const day = today();
  const key = counterKey(game.id);
  const counter = await tx.dailyCounter.findUnique({ where: { userId_dayKey_key: { userId, dayKey: day, key } } });
  const earnedBefore = counter?.amount ?? 0;
  const earned = Math.max(0, Math.min(reward, game.dailyCap - earnedBefore));

  let coins: number;
  if (earned > 0) {
    coins = await credit(tx, userId, earned, key, sessionId);
    await tx.dailyCounter.upsert({
      where: { userId_dayKey_key: { userId, dayKey: day, key } },
      create: { userId, dayKey: day, key, amount: earned },
      update: { amount: { increment: earned } },
    });
  } else {
    coins = (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coins: true } })).coins;
  }
  await tx.minigameSession.update({ where: { id: sessionId }, data: { coinsAwarded: earned } });
  return { earned, coins, earnedToday: earnedBefore + earned, dailyCap: game.dailyCap, capped: earned < reward };
}

export interface SoccerMatchPlayer {
  userId: string;
  scored: number;
  conceded: number;
  /** Left before the end: gets nothing. */
  left: boolean;
  /** The other player left, so this one wins whatever the score. */
  wonByForfeit?: boolean;
}

/**
 * Pays both players of a 2-player match. The server ran the match itself (services/soccerSim.ts),
 * so the score is real. Each player gets a finished round in their game history.
 */
export async function paySoccerMatch(gameId: string, startedAt: Date, players: SoccerMatchPlayer[]) {
  const game = findGame(gameId);
  if (game.kind !== 'soccer') throw badRequest("That isn't a soccer game.");
  const paid = new Map<string, Awaited<ReturnType<typeof payRound>>>();
  for (const p of players) {
    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.minigameSession.create({
        data: { userId: p.userId, gameId, seed: 0, startedAt, finishedAt: clock.now(), score: p.scored },
      });
      const reward = p.left ? 0 : soccerReward(game, p.scored, p.wonByForfeit ? -1 : p.conceded);
      return payRound(tx, p.userId, game, session.id, reward);
    });
    paid.set(p.userId, result);
  }
  return paid;
}

function checkArcadeScore(game: ArcadeMinigame, score: number | undefined, elapsedSeconds: number) {
  if (score === undefined || !Number.isInteger(score) || score < 0) {
    throw badRequest('Missing score.', 'invalid_score');
  }
  if (elapsedSeconds < game.minSeconds) {
    throw badRequest('That round was too short to count.', 'too_fast');
  }
  if (score > game.maxPointsPerSecond * elapsedSeconds) {
    throw badRequest("That score doesn't add up. Try another round!", 'implausible_score');
  }
  return score;
}

/** Soccer pays per goal you scored, plus a bonus for a win or a draw. */
function scoreSoccer(game: SoccerMinigame, scored: number | undefined, conceded: number | undefined, elapsedSeconds: number) {
  const valid = (n: number | undefined): n is number => n !== undefined && Number.isInteger(n) && n >= 0;
  if (!valid(scored) || !valid(conceded)) throw badRequest('Missing score.', 'invalid_score');
  if (elapsedSeconds < game.minSeconds) throw badRequest('That match was too short to count.', 'too_fast');
  if (scored + conceded > (game.maxGoalsPerMinute * elapsedSeconds) / 60) {
    throw badRequest("That score doesn't add up. Try another match!", 'implausible_score');
  }
  return { finalScore: scored, reward: soccerReward(game, scored, conceded) };
}

function soccerReward(game: SoccerMinigame, scored: number, conceded: number) {
  const bonus = scored > conceded ? game.winBonus : scored === conceded ? game.drawBonus : 0;
  return Math.min(scored * game.coinsPerGoal + bonus, game.maxCoinsPerRound);
}

/** Shop shifts: the server makes the orders again from the seed and pays for each one made right. */
function scoreKitchen(game: KitchenMinigame, seed: number, served: (string[] | null)[] | undefined, elapsedSeconds: number) {
  if (!served) throw badRequest('Missing orders.', 'invalid_score');
  if (elapsedSeconds < game.minSeconds) throw badRequest('That shift was too short to count.', 'too_fast');
  // served.length = how many customers ordered, served or not.
  if (served.length > Math.ceil((game.maxOrdersPerMinute * elapsedSeconds) / 60)) {
    throw badRequest("That's more orders than anyone could make. Try another shift!", 'implausible_score');
  }
  const right = countRightOrders(game, seed, served);
  return { finalScore: right, reward: Math.min(right * game.coinsPerOrder, game.maxCoinsPerRound) };
}

function scoreTrivia(game: TriviaMinigame, rawPayload: string | null) {
  const payload = JSON.parse(rawPayload ?? '{}') as TriviaPayload;
  const { triviaById } = getGameData();
  const correct = payload.questions.filter((q, i) => triviaById.get(q.id)?.answer === payload.answers[i]).length;
  const perfect = correct === payload.questions.length;
  return { finalScore: correct, reward: correct * game.coinsPerCorrect + (perfect ? game.perfectBonus : 0) };
}
