// The Park easel: 2-4 players paint the same prompt against the clock, then vote for their
// favorite painting that isn't their own. No sockets in here, so it is easy to test;
// server/src/realtime.ts connects it to Socket.io and calls tick() twice a second.
//
// Paintings are brush strokes in the painting.json palette, checked here one by one, so
// nobody can send a picture file. Everything lives in memory: a restart ends the round.
// Coins are paid by payPaintingRound() (the only part that touches the database).
import { randomInt, randomUUID } from 'node:crypto';
import type {
  ChatPersonDTO,
  PaintEntryDTO,
  PaintGalleryDTO,
  PaintPhase,
  PaintResult,
  PaintRewardDTO,
  PaintRulesDTO,
  PaintStateDTO,
  PaintStroke,
  PaintingConfig,
} from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { credit } from './wallet.ts';

/** DailyCounter key: coins earned at the easel today. Also the ledger reason. */
export const PAINTING_KEY = 'painting:round';

interface Painter {
  id: string;
  displayName: string;
  strokes: PaintStroke[];
  points: number;
  lastStrokeAt: number;
  done: boolean;
  vote: string | null;
}

interface Entry {
  id: string;
  userId: string;
  displayName: string;
  strokes: PaintStroke[];
  votes: number;
  winner: boolean;
}

/** What payPaintingRound() needs once a round is over. */
export interface FinishedRound {
  roundId: string;
  players: { userId: string; strokes: number; winner: boolean }[];
}

const ok: PaintResult = { ok: true };
const no = (message: string): PaintResult => ({ ok: false, message });

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** A stroke as sent by a browser, checked against the rules. Returns a clean copy, or why not. */
export function readStroke(raw: unknown, rules: PaintingConfig): PaintStroke | string {
  if (!raw || typeof raw !== 'object') return 'That brush stroke was broken.';
  const { c, s, p } = raw as Record<string, unknown>;
  if (!Number.isInteger(c) || (c as number) < 0 || (c as number) >= rules.palette.length) return 'Pick one of the paints.';
  if (!Number.isInteger(s) || (s as number) < 0 || (s as number) >= rules.brushSizes.length) return 'Pick one of the brushes.';
  if (!Array.isArray(p) || p.length < 2 || p.length % 2 !== 0 || p.length > rules.maxPointsPerStroke * 2) {
    return 'That brush stroke was broken.';
  }
  for (let i = 0; i < p.length; i++) {
    const v = p[i];
    const max = i % 2 === 0 ? rules.canvasWidth : rules.canvasHeight;
    if (!Number.isInteger(v) || v < 0 || v > max) return 'That brush stroke went off the canvas.';
  }
  return { c: c as number, s: s as number, p: [...(p as number[])] };
}

export class PaintStudio {
  phase: PaintPhase = 'lobby';
  /** In join order; the first one is the host (presses Start). */
  private players: Painter[] = [];
  private roundId: string | null = null;
  private prompt: string | null = null;
  private lastPrompt: string | null = null;
  private endsAt: number | null = null;
  private entries: Entry[] = [];
  private note: string | undefined;
  private rewards = new Map<string, PaintRewardDTO>();
  private payout: FinishedRound | null = null;

  /** Set by the socket layer: is this player still connected? Checked when a round ends. */
  isOnline: (userId: string) => boolean = () => true;

  private get rules() {
    return getGameData().painting;
  }

  private now() {
    return clock.now().getTime();
  }

  private find(userId: string) {
    return this.players.find((p) => p.id === userId);
  }

  rulesDTO(): PaintRulesDTO {
    const r = this.rules;
    return {
      minPlayers: r.minPlayers,
      maxPlayers: r.maxPlayers,
      paintSeconds: r.paintSeconds,
      voteSeconds: r.voteSeconds,
      canvasWidth: r.canvasWidth,
      canvasHeight: r.canvasHeight,
      palette: r.palette,
      brushSizes: r.brushSizes,
      maxStrokes: r.maxStrokes,
      maxPointsPerStroke: r.maxPointsPerStroke,
      coinsForPainting: r.coinsForPainting,
      winnerBonus: r.winnerBonus,
      dailyCap: r.dailyCap,
      minStrokesForReward: r.minStrokesForReward,
    };
  }

  join(person: ChatPersonDTO): PaintResult {
    if (this.find(person.id)) return ok;
    if (this.phase !== 'lobby') return no('A round is going on right now. You can join when it ends!');
    if (this.players.length >= this.rules.maxPlayers) return no(`The easel is full (${this.rules.maxPlayers} painters). Wait for the next round!`);
    this.players.push({ id: person.id, displayName: person.displayName, strokes: [], points: 0, lastStrokeAt: 0, done: false, vote: null });
    return ok;
  }

  /** Step away from the easel. Only between rounds; during a round your painting stays in. */
  leave(userId: string): PaintResult {
    if (!this.find(userId)) return ok;
    if (this.phase === 'painting' || this.phase === 'voting') return no('You can leave when this round is over.');
    this.players = this.players.filter((p) => p.id !== userId);
    return ok;
  }

  start(userId: string): PaintResult {
    if (this.phase !== 'lobby') return no('A round is already going.');
    if (this.players[0]?.id !== userId) return no('The first painter at the easel starts the round.');
    if (this.players.length < this.rules.minPlayers) return no(`You need at least ${this.rules.minPlayers} painters to start.`);

    const prompts = this.rules.prompts.filter((p) => p !== this.lastPrompt);
    this.prompt = prompts[randomInt(prompts.length)]!;
    this.lastPrompt = this.prompt;
    this.roundId = randomUUID();
    this.phase = 'painting';
    this.endsAt = this.now() + this.rules.paintSeconds * 1000;
    this.entries = [];
    this.note = undefined;
    this.rewards.clear();
    for (const p of this.players) Object.assign(p, { strokes: [], points: 0, lastStrokeAt: 0, done: false, vote: null });
    return ok;
  }

  private painter(userId: string): Painter | PaintResult {
    if (this.phase !== 'painting') return no('Painting time is over.');
    const me = this.find(userId);
    if (!me) return no('You are not painting in this round.');
    if (me.done) return no('You already said you are done.');
    return me;
  }

  stroke(userId: string, raw: unknown): PaintResult {
    const me = this.painter(userId);
    if ('ok' in me) return me;
    const rules = this.rules;
    const stroke = readStroke(raw, rules);
    if (typeof stroke === 'string') return no(stroke);
    const now = this.now();
    if (now - me.lastStrokeAt < rules.minStrokeGapMs) return no('Whoa, slow down a little!');
    const points = stroke.p.length / 2;
    if (me.strokes.length >= rules.maxStrokes || me.points + points > rules.maxPointsPerPainting) {
      return no('Your canvas is full! Undo something to keep painting.');
    }
    me.strokes.push(stroke);
    me.points += points;
    me.lastStrokeAt = now;
    return ok;
  }

  undo(userId: string): PaintResult {
    const me = this.painter(userId);
    if ('ok' in me) return me;
    const gone = me.strokes.pop();
    if (gone) me.points -= gone.p.length / 2;
    return ok;
  }

  clear(userId: string): PaintResult {
    const me = this.painter(userId);
    if ('ok' in me) return me;
    me.strokes = [];
    me.points = 0;
    return ok;
  }

  /** "I'm done". When everyone is, voting starts right away. */
  done(userId: string): PaintResult {
    const me = this.painter(userId);
    if ('ok' in me) return me;
    me.done = true;
    if (this.players.every((p) => p.done)) this.startVoting();
    return ok;
  }

  vote(userId: string, entryId: unknown): PaintResult {
    if (this.phase !== 'voting') return no('Voting is over.');
    const me = this.find(userId);
    if (!me) return no('Only the painters in this round can vote.');
    const entry = this.entries.find((e) => e.id === entryId);
    if (!entry) return no('Pick one of the paintings.');
    if (entry.userId === userId) return no("You can't vote for your own painting!");
    me.vote = entry.id;
    if (this.players.every((p) => p.vote || !this.canVote(p.id))) this.finish();
    return ok;
  }

  private canVote(userId: string) {
    return this.entries.some((e) => e.userId !== userId);
  }

  private startVoting() {
    // Blank canvases sit this one out. The order is shuffled so nobody can guess whose is whose.
    this.entries = shuffled(this.players.filter((p) => p.strokes.length > 0)).map((p) => ({
      id: randomUUID().slice(0, 8),
      userId: p.id,
      displayName: p.displayName,
      strokes: p.strokes,
      votes: 0,
      winner: false,
    }));
    if (this.entries.length < 2) {
      this.finish(this.entries.length ? 'Only one painting was made, so there was nothing to vote on.' : 'Nobody painted anything this time!');
      return;
    }
    this.phase = 'voting';
    this.endsAt = this.now() + this.rules.voteSeconds * 1000;
  }

  private finish(note?: string) {
    for (const p of this.players) {
      const entry = p.vote ? this.entries.find((e) => e.id === p.vote) : undefined;
      if (entry) entry.votes++;
    }
    const top = Math.max(0, ...this.entries.map((e) => e.votes));
    for (const e of this.entries) e.winner = top > 0 && e.votes === top;
    this.note = note ?? (top === 0 ? 'Nobody voted, so there is no winner this time.' : undefined);
    this.phase = 'results';
    this.endsAt = this.now() + this.rules.resultsSeconds * 1000;
    this.payout = {
      roundId: this.roundId!,
      players: this.players.map((p) => ({
        userId: p.id,
        strokes: p.strokes.length,
        winner: this.entries.some((e) => e.userId === p.id && e.winner),
      })),
    };
  }

  private backToLobby() {
    this.phase = 'lobby';
    this.endsAt = null;
    this.prompt = null;
    this.entries = [];
    this.note = undefined;
    this.rewards.clear();
    // Painters who are still here stay at the easel for another round.
    this.players = this.players.filter((p) => this.isOnline(p.id));
    for (const p of this.players) Object.assign(p, { strokes: [], points: 0, done: false, vote: null });
  }

  /** Moves on when the timer runs out. Returns true if anything changed. */
  tick(): boolean {
    if (this.endsAt === null || this.now() < this.endsAt) return false;
    if (this.phase === 'painting') this.startVoting();
    else if (this.phase === 'voting') this.finish();
    else if (this.phase === 'results') this.backToLobby();
    return true;
  }

  /** The round that just ended, once (the socket layer pays it). */
  takePayout(): FinishedRound | null {
    const p = this.payout;
    this.payout = null;
    return p;
  }

  setRewards(roundId: string, rewards: Map<string, PaintRewardDTO>) {
    if (roundId !== this.roundId || this.phase !== 'results') return;
    for (const [id, r] of rewards) this.rewards.set(id, r);
  }

  gallery(): PaintGalleryDTO | null {
    if ((this.phase !== 'voting' && this.phase !== 'results') || !this.roundId) return null;
    return { roundId: this.roundId, paintings: this.entries.map((e) => ({ id: e.id, strokes: e.strokes })) };
  }

  state(viewerId: string): PaintStateDTO {
    const me = this.find(viewerId);
    const results = this.phase === 'results';
    const entries: PaintEntryDTO[] = this.entries.map((e) => ({
      id: e.id,
      mine: e.userId === viewerId,
      ...(results ? { artist: e.displayName, votes: e.votes, winner: e.winner } : {}),
    }));
    return {
      phase: this.phase,
      roundId: this.phase === 'lobby' ? null : this.roundId,
      players: this.players.map((p, i) => ({
        id: p.id,
        displayName: p.displayName,
        host: i === 0,
        ready: this.phase === 'painting' ? p.done : this.phase === 'voting' ? !!p.vote : false,
      })),
      joined: !!me,
      prompt: this.prompt,
      endsAt: this.endsAt === null ? null : new Date(this.endsAt).toISOString(),
      serverNow: clock.now().toISOString(),
      entries,
      myVote: me?.vote ?? null,
      ...(this.phase === 'painting' && me ? { myStrokes: me.strokes } : {}),
      myReward: this.rewards.get(viewerId) ?? null,
      ...(this.note ? { note: this.note } : {}),
    };
  }
}

/** Pays everyone in a finished round, up to the daily cap. Safe to call twice for one round. */
export async function payPaintingRound(round: FinishedRound): Promise<Map<string, PaintRewardDTO>> {
  const { painting, config } = getGameData();
  const day = dayKey(clock.now(), config.dailyResetTimezone);
  const rewards = new Map<string, PaintRewardDTO>();

  for (const p of round.players) {
    const worth = (p.strokes >= painting.minStrokesForReward ? painting.coinsForPainting : 0) + (p.winner ? painting.winnerBonus : 0);
    if (worth <= 0) continue;
    const reward = await prisma.$transaction(async (tx) => {
      const paid = await tx.coinLedger.findFirst({ where: { userId: p.userId, reason: PAINTING_KEY, refId: round.roundId } });
      if (paid) return null;
      const where = { userId_dayKey_key: { userId: p.userId, dayKey: day, key: PAINTING_KEY } };
      const before = (await tx.dailyCounter.findUnique({ where }))?.amount ?? 0;
      const earned = Math.max(0, Math.min(worth, painting.dailyCap - before));
      let coins: number;
      if (earned > 0) {
        coins = await credit(tx, p.userId, earned, PAINTING_KEY, round.roundId);
        await tx.dailyCounter.upsert({
          where,
          create: { userId: p.userId, dayKey: day, key: PAINTING_KEY, amount: earned },
          update: { amount: { increment: earned } },
        });
      } else {
        coins = (await tx.user.findUniqueOrThrow({ where: { id: p.userId }, select: { coins: true } })).coins;
      }
      return { earned, capped: earned < worth, coins };
    });
    if (reward) rewards.set(p.userId, reward);
  }
  return rewards;
}
