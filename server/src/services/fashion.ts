// The Fashion Show: a theme is announced, everyone dresses up from the backstage rack (every
// outfit in the game, borrowed just for the show), then walks the runway to the beat. The judges
// score each look against the theme, add the runway score, and the most points wins.
//
// Shows are live: whoever walks in within the lobby time competes together, and NPC models fill
// the empty spots, so it works with one player too. No sockets in here, so it is easy to test;
// server/src/realtime.ts connects it to Socket.io and calls tick() twice a second. Everything
// lives in memory (a restart ends the show). Coins are paid by payFashionShow().
import { randomInt, randomUUID } from 'node:crypto';
import {
  CLOTHING_SLOTS,
  RUNWAY_MOVES,
  type ChatPersonDTO,
  type ClothingSlot,
  type FashionConfig,
  type FashionModelDTO,
  type FashionOutfit,
  type FashionPhase,
  type FashionResult,
  type FashionRewardDTO,
  type FashionRulesDTO,
  type FashionStateDTO,
  type Item,
  type RunwayMove,
  type RunwayTap,
} from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { dayKey } from '../lib/dayKey.ts';
import { credit } from './wallet.ts';

/** DailyCounter key: coins earned at the Fashion Show today. Also the ledger reason. */
export const FASHION_KEY = 'fashion:show';

type Theme = FashionConfig['themes'][number];

interface Model {
  id: string;
  displayName: string;
  npc: boolean;
  speciesId: string;
  colorId: string;
  outfit: FashionOutfit;
  ready: boolean;
  walked: boolean;
  runwayScore: number;
  outfitScore: number;
  comments: string[];
  place: number;
}

/** What payFashionShow() needs once a show is over. */
export interface FinishedShow {
  showId: string;
  players: { userId: string; place: number }[];
}

const ok: FashionResult = { ok: true };
const no = (message: string): FashionResult => ({ ok: false, message });
const pick = <T>(list: readonly T[]): T => list[randomInt(list.length)]!;
const rand = () => randomInt(1_000_000) / 1_000_000;

function shuffled<T>(list: readonly T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

const clothing = (itemsById: Map<string, Item>, id: unknown) => {
  const item = typeof id === 'string' ? itemsById.get(id) : undefined;
  return item?.category === 'clothing' && !item.retired ? item : null;
};

/** An outfit as sent by a browser: any clothing from the rack, each in its own slot. */
export function readOutfit(raw: unknown, itemsById: Map<string, Item>): FashionOutfit | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'That outfit got tangled.';
  const out: FashionOutfit = {};
  for (const [slot, id] of Object.entries(raw as Record<string, unknown>)) {
    if (!(CLOTHING_SLOTS as readonly string[]).includes(slot)) return 'That outfit got tangled.';
    if (id === null || id === undefined || id === '') continue;
    const item = clothing(itemsById, id);
    if (!item || !('slot' in item) || item.slot !== slot) return "That isn't on the rack.";
    out[slot as ClothingSlot] = item.id;
  }
  return out;
}

/** Runway timing. Beat i of the walk comes at (leadBeats + i) beats after you start. */
const beatMs = (rules: FashionConfig['runway']) => 60_000 / rules.bpm;

/** The taps a browser sent for its walk, checked. */
export function readTaps(raw: unknown, rules: FashionConfig['runway']): RunwayTap[] | string {
  if (!Array.isArray(raw) || raw.length > rules.steps.length * 3) return 'That walk got scrambled.';
  const longest = (rules.leadBeats + rules.steps.length + 8) * beatMs(rules);
  const out: RunwayTap[] = [];
  let last = 0;
  for (const tap of raw) {
    const { k, t } = (tap ?? {}) as Record<string, unknown>;
    if (!(RUNWAY_MOVES as readonly unknown[]).includes(k) || typeof t !== 'number' || !Number.isFinite(t) || t < last || t > longest) {
      return 'That walk got scrambled.';
    }
    out.push({ k: k as RunwayMove, t: Math.round(t) });
    last = t;
  }
  return out;
}

/** The best runway score there is (every beat perfect). */
export function maxRunwayScore(rules: FashionConfig['runway']) {
  return rules.steps.reduce((sum, m) => sum + rules.perfectPoints * (m === 'P' ? rules.poseMultiplier : 1), 0) + rules.flawlessBonus;
}

/** Scores a walk: the right move on each beat, close to the beat. Keys on no beat are stumbles. */
export function scoreRunway(taps: RunwayTap[], rules: FashionConfig['runway']) {
  const beat = beatMs(rules);
  const used = new Set<number>();
  let score = 0;
  let clean = true;
  rules.steps.forEach((move, i) => {
    const at = (rules.leadBeats + i) * beat;
    let best = -1;
    let bestOff = Infinity;
    taps.forEach((tap, j) => {
      const off = Math.abs(tap.t - at);
      if (!used.has(j) && off <= rules.goodMs && off < bestOff) {
        best = j;
        bestOff = off;
      }
    });
    if (best < 0) {
      clean = false;
      return;
    }
    used.add(best);
    if (taps[best]!.k !== move) {
      clean = false;
      return;
    }
    const mult = move === 'P' ? rules.poseMultiplier : 1;
    score += (bestOff <= rules.perfectMs ? rules.perfectPoints : rules.goodPoints) * mult;
  });
  const stumbles = taps.length - used.size;
  if (clean && stumbles === 0) score += rules.flawlessBonus;
  return Math.max(0, score - stumbles * rules.stumblePenalty);
}

/** The judges' score for an outfit, and what they say about it. */
export function judgeOutfit(outfit: FashionOutfit, theme: Theme, itemsById: Map<string, Item>, judging: FashionConfig['judging']) {
  const fits = new Set(theme.itemIds);
  let score = 0;
  let worn = 0;
  let onTheme = 0;
  const comments: string[] = [];
  for (const slot of CLOTHING_SLOTS) {
    const id = outfit[slot];
    if (!id) continue;
    worn++;
    if (fits.has(id)) {
      onTheme++;
      score += judging.onTheme;
      if (comments.length < 2) comments.push(`Love the ${itemsById.get(id)?.name ?? 'look'}!`);
    } else score += judging.offTheme;
  }
  if (worn === CLOTHING_SLOTS.length) score += judging.fullOutfit;
  if (onTheme === CLOTHING_SLOTS.length) {
    score += judging.perfectTheme;
    comments.unshift(`A perfect ${theme.name} look!`);
  }
  if (worn === 0) comments.push('Where are the clothes?!');
  else if (onTheme === 0) comments.push(`Cute, but not very ${theme.name}...`);
  return { score, comments: comments.slice(0, 2) };
}

export class FashionShow {
  phase: FashionPhase = 'lobby';
  /** Real players, in join order (the first one is the host). */
  private players: Model[] = [];
  /** The line-up during a show: players plus NPC models. */
  private lineup: Model[] = [];
  private showId: string | null = null;
  private theme: Theme | null = null;
  private lastThemeId: string | null = null;
  private endsAt: number | null = null;
  private note: string | undefined;
  private rewards = new Map<string, FashionRewardDTO>();
  private payout: FinishedShow | null = null;

  /** Set by the socket layer: is this player still connected? Checked when a show ends. */
  isOnline: (userId: string) => boolean = () => true;

  private get rules() {
    return getGameData().fashion;
  }

  private now() {
    return clock.now().getTime();
  }

  private find(userId: string) {
    return this.players.find((p) => p.id === userId);
  }

  rulesDTO(): FashionRulesDTO {
    const r = this.rules;
    return {
      maxPlayers: r.maxPlayers,
      models: r.models,
      dressSeconds: r.dressSeconds,
      runwaySeconds: r.runwaySeconds,
      bpm: r.runway.bpm,
      leadBeats: r.runway.leadBeats,
      steps: r.runway.steps,
      perfectMs: r.runway.perfectMs,
      goodMs: r.runway.goodMs,
      placeCoins: r.placeCoins,
      dailyCap: r.dailyCap,
    };
  }

  private blank(id: string, displayName: string, npc: boolean, speciesId: string, colorId: string): Model {
    return { id, displayName, npc, speciesId, colorId, outfit: {}, ready: false, walked: false, runwayScore: 0, outfitScore: 0, comments: [], place: 0 };
  }

  /** Walk in with one of your pets. */
  join(person: ChatPersonDTO, pet: { speciesId: string; colorId: string }): FashionResult {
    const me = this.find(person.id);
    if (me) {
      if (this.phase === 'lobby') Object.assign(me, { speciesId: pet.speciesId, colorId: pet.colorId });
      return ok;
    }
    if (this.phase !== 'lobby') return no("A show is on right now! You can walk in the next one.");
    if (this.players.length >= this.rules.maxPlayers) return no('The show is full. Catch the next one!');
    this.players.push(this.blank(person.id, person.displayName, false, pet.speciesId, pet.colorId));
    if (this.endsAt === null) this.endsAt = this.now() + this.rules.lobbySeconds * 1000;
    if (this.players.length >= this.rules.maxPlayers) this.beginDressing();
    return ok;
  }

  /** Step out. Not while dressing or walking: your look stays in the show. */
  leave(userId: string): FashionResult {
    if (!this.find(userId)) return ok;
    if (this.phase === 'dressing' || this.phase === 'runway') return no('You can leave when the show is over.');
    this.players = this.players.filter((p) => p.id !== userId);
    if (this.phase === 'lobby' && !this.players.length) this.endsAt = null;
    return ok;
  }

  /** The first player can start without waiting for more. */
  start(userId: string): FashionResult {
    if (this.phase !== 'lobby') return no('The show already started.');
    if (this.players[0]?.id !== userId) return no('The first model in line starts the show.');
    this.beginDressing();
    return ok;
  }

  private beginDressing() {
    const r = this.rules;
    const themes = r.themes.filter((t) => t.id !== this.lastThemeId);
    this.theme = pick(themes.length ? themes : r.themes);
    this.lastThemeId = this.theme.id;
    this.showId = randomUUID();
    this.phase = 'dressing';
    this.endsAt = this.now() + r.dressSeconds * 1000;
    this.note = undefined;
    this.rewards.clear();
    for (const p of this.players) Object.assign(p, { outfit: {}, ready: false, walked: false, runwayScore: 0, outfitScore: 0, comments: [], place: 0 });
    const npcs = shuffled(r.npcModels)
      .slice(0, Math.max(0, r.models - this.players.length))
      .map((m, i) => {
        const model = this.blank(`npc:${i}`, m.name, true, m.speciesId, m.colorId);
        model.outfit = this.npcOutfit(m.skill);
        model.ready = true;
        model.walked = true;
        const best = maxRunwayScore(r.runway);
        model.runwayScore = Math.min(best, Math.round(best * (0.3 + 0.6 * m.skill) * (0.8 + 0.3 * rand())));
        return model;
      });
    this.lineup = [...this.players, ...npcs];
  }

  /** NPCs pick from the rack too: the better they are, the more often it fits the theme. */
  private npcOutfit(skill: number): FashionOutfit {
    const { items } = getGameData();
    const theme = this.theme!;
    const out: FashionOutfit = {};
    for (const slot of CLOTHING_SLOTS) {
      const rack = items.filter((i) => i.category === 'clothing' && !i.retired && i.slot === slot);
      const fits = rack.filter((i) => theme.itemIds.includes(i.id));
      if (rand() > 0.4 + skill * 0.6) continue; // forgot this one
      const from = fits.length && rand() < 0.15 + skill * 0.75 ? fits : rack;
      if (from.length) out[slot] = pick(from).id;
    }
    return out;
  }

  dress(userId: string, raw: unknown): FashionResult {
    if (this.phase !== 'dressing') return no('Dressing time is over.');
    const me = this.find(userId);
    if (!me) return no('You are not in this show.');
    const outfit = readOutfit(raw, getGameData().itemsById);
    if (typeof outfit === 'string') return no(outfit);
    me.outfit = outfit;
    return ok;
  }

  /** "I'm ready!" When everyone is, the runway starts right away. */
  ready(userId: string): FashionResult {
    if (this.phase !== 'dressing') return no('Dressing time is over.');
    const me = this.find(userId);
    if (!me) return no('You are not in this show.');
    me.ready = true;
    if (this.players.every((p) => p.ready)) this.beginRunway();
    return ok;
  }

  private beginRunway() {
    this.phase = 'runway';
    this.endsAt = this.now() + this.rules.runwaySeconds * 1000;
  }

  walk(userId: string, raw: unknown): FashionResult {
    if (this.phase !== 'runway') return no('The runway is closed.');
    const me = this.find(userId);
    if (!me) return no('You are not in this show.');
    if (me.walked) return no('You already walked!');
    const taps = readTaps(raw, this.rules.runway);
    if (typeof taps === 'string') return no(taps);
    me.runwayScore = scoreRunway(taps, this.rules.runway);
    me.walked = true;
    if (this.players.every((p) => p.walked)) this.finish();
    return ok;
  }

  private finish() {
    const { itemsById } = getGameData();
    const r = this.rules;
    const best = maxRunwayScore(r.runway);
    for (const m of this.lineup) {
      const judged = judgeOutfit(m.outfit, this.theme!, itemsById, r.judging);
      m.outfitScore = judged.score;
      m.comments = judged.comments;
      if (m.runwayScore >= best * 0.8) m.comments.push('What a walk!');
      else if (!m.npc && !m.walked) m.comments.push('Missed the runway!');
    }
    const total = (m: Model) => m.outfitScore + m.runwayScore;
    const ranked = [...this.lineup].sort((a, b) => total(b) - total(a) || b.runwayScore - a.runwayScore || Number(a.npc) - Number(b.npc));
    ranked.forEach((m, i) => {
      const prev = ranked[i - 1];
      m.place = prev && total(prev) === total(m) && prev.runwayScore === m.runwayScore ? prev.place : i + 1;
    });
    this.lineup = ranked;
    this.phase = 'results';
    this.endsAt = this.now() + r.resultsSeconds * 1000;
    this.payout = { showId: this.showId!, players: this.players.map((p) => ({ userId: p.id, place: p.place })) };
  }

  private backToLobby() {
    this.phase = 'lobby';
    this.theme = null;
    this.lineup = [];
    this.note = undefined;
    this.rewards.clear();
    // Players who are still here stay in line for another show.
    this.players = this.players.filter((p) => this.isOnline(p.id));
    for (const p of this.players) Object.assign(p, { outfit: {}, ready: false, walked: false, runwayScore: 0, outfitScore: 0, comments: [], place: 0 });
    this.endsAt = this.players.length ? this.now() + this.rules.lobbySeconds * 1000 : null;
  }

  /** Moves on when the timer runs out. Returns true if anything changed. */
  tick(): boolean {
    if (this.endsAt === null || this.now() < this.endsAt) return false;
    if (this.phase === 'lobby') {
      if (this.players.length) this.beginDressing();
      else this.endsAt = null;
    } else if (this.phase === 'dressing') this.beginRunway();
    else if (this.phase === 'runway') this.finish();
    else this.backToLobby();
    return true;
  }

  /** The show that just ended, once (the socket layer pays it). */
  takePayout(): FinishedShow | null {
    const p = this.payout;
    this.payout = null;
    return p;
  }

  setRewards(showId: string, rewards: Map<string, FashionRewardDTO>) {
    if (showId !== this.showId || this.phase !== 'results') return;
    for (const [id, reward] of rewards) this.rewards.set(id, reward);
  }

  state(viewerId: string): FashionStateDTO {
    const me = this.find(viewerId);
    const shown = this.phase === 'lobby' ? this.players : this.lineup;
    const reveal = this.phase === 'runway' || this.phase === 'results';
    const results = this.phase === 'results';
    const models: FashionModelDTO[] = shown.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      npc: m.npc,
      speciesId: m.speciesId,
      colorId: m.colorId,
      ready: this.phase === 'dressing' ? m.ready : this.phase === 'runway' ? m.walked : false,
      ...(reveal || m.id === viewerId ? { outfit: m.outfit } : {}),
      ...(results
        ? { outfitScore: m.outfitScore, runwayScore: m.runwayScore, total: m.outfitScore + m.runwayScore, place: m.place, comments: m.comments }
        : {}),
    }));
    return {
      phase: this.phase,
      showId: this.phase === 'lobby' ? null : this.showId,
      theme: this.theme && this.phase !== 'lobby' ? { name: this.theme.name, prompt: this.theme.prompt } : null,
      endsAt: this.endsAt === null ? null : new Date(this.endsAt).toISOString(),
      serverNow: clock.now().toISOString(),
      models,
      joined: !!me,
      host: this.phase === 'lobby' && this.players[0]?.id === viewerId,
      myOutfit: me?.outfit ?? {},
      myWalkDone: !!me?.walked,
      myReward: this.rewards.get(viewerId) ?? null,
      ...(this.note ? { note: this.note } : {}),
    };
  }
}

/** Pays everyone in a finished show by their place, up to the daily cap. Safe to call twice. */
export async function payFashionShow(show: FinishedShow): Promise<Map<string, FashionRewardDTO>> {
  const { fashion, config } = getGameData();
  const day = dayKey(clock.now(), config.dailyResetTimezone);
  const rewards = new Map<string, FashionRewardDTO>();
  for (const p of show.players) {
    const worth = fashion.placeCoins[p.place - 1] ?? fashion.placeCoins.at(-1)!;
    const reward = await prisma.$transaction(async (tx) => {
      const paid = await tx.coinLedger.findFirst({ where: { userId: p.userId, reason: FASHION_KEY, refId: show.showId } });
      if (paid) return null;
      const where = { userId_dayKey_key: { userId: p.userId, dayKey: day, key: FASHION_KEY } };
      const before = (await tx.dailyCounter.findUnique({ where }))?.amount ?? 0;
      const earned = Math.max(0, Math.min(worth, fashion.dailyCap - before));
      let coins: number;
      if (earned > 0) {
        coins = await credit(tx, p.userId, earned, FASHION_KEY, show.showId);
        await tx.dailyCounter.upsert({
          where,
          create: { userId: p.userId, dayKey: day, key: FASHION_KEY, amount: earned },
          update: { amount: { increment: earned } },
        });
      } else {
        coins = (await tx.user.findUniqueOrThrow({ where: { id: p.userId }, select: { coins: true } })).coins;
      }
      return { place: p.place, earned, capped: earned < worth, coins };
    });
    if (reward) rewards.set(p.userId, reward);
  }
  return rewards;
}
