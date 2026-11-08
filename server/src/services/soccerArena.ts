// 2-player Pet Soccer: challenges, the waiting line at the soccer gate, and the matches
// themselves. All in memory (a server restart just ends any match in progress). The server
// runs the match (soccerSim.ts) and pays both players from the real score; browsers only send
// which way they're running and when they kick. No sockets in here: `send` delivers messages,
// so tests can drive it directly.
import { randomUUID } from 'node:crypto';
import { SOCCER_GAME_ID } from '@kk/shared';
import type {
  ChatPersonDTO,
  SoccerEndDTO,
  SoccerMatchDTO,
  SoccerMinigame,
  SoccerResult,
  SoccerServerEvents,
} from '@kk/shared';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { paySoccerMatch, type SoccerMatchPlayer } from './minigames.ts';
import type { PetLooks } from './presence.ts';
import { SoccerSim, type Seat } from './soccerSim.ts';

/** A challenge nobody answers goes away after this. */
export const CHALLENGE_MS = 30_000;
/** Both players must open the match within this long. */
export const JOIN_MS = 45_000;
/** A player whose tab closed has this long to come back before they lose. */
export const AWAY_MS = 15_000;

export type Target = { user: string } | { socket: string } | 'all';
export type Send = <E extends keyof SoccerServerEvents>(to: Target, event: E, ...args: Parameters<SoccerServerEvents[E]>) => void;
export type Payout = typeof paySoccerMatch;

interface Challenge {
  id: string;
  from: ChatPersonDTO;
  to: ChatPersonDTO;
  expiresAt: number;
}

interface SeatState {
  person: ChatPersonDTO;
  socketId: string | null;
  pet: PetLooks | null;
  /** Has opened the match at least once. */
  joined: boolean;
  awaySince: number | null;
}

interface Match {
  id: string;
  game: SoccerMinigame;
  seats: [SeatState, SeatState];
  sim: SoccerSim | null;
  createdAt: number;
  startedAt: Date | null;
}

const seatOf = (person: ChatPersonDTO): SeatState => ({ person, socketId: null, pet: null, joined: false, awaySince: null });

function soccerGame(): SoccerMinigame | null {
  const game = getGameData().minigamesById.get(SOCCER_GAME_ID);
  return game?.kind === 'soccer' ? game : null;
}

export class SoccerArena {
  private challenges = new Map<string, Challenge>();
  private queue: { socketId: string; person: ChatPersonDTO }[] = [];
  private matches = new Map<string, Match>();
  /** user id -> their match. */
  private userMatch = new Map<string, string>();
  /** socket id -> the match (and seat) it is playing in. */
  private socketSeat = new Map<string, { matchId: string; seat: Seat }>();

  constructor(
    private send: Send,
    private pay: Payout = paySoccerMatch,
  ) {}

  matchOf(userId: string) {
    return this.userMatch.get(userId) ?? null;
  }

  /** Ask `to` to play. `to` is null when they aren't online. */
  challenge(from: ChatPersonDTO, to: ChatPersonDTO | null): SoccerResult & { challengeId?: string } {
    if (!to) return { ok: false, message: "They aren't in town right now." };
    if (to.id === from.id) return { ok: false, message: "You can't play against yourself!" };
    if (!soccerGame()) return { ok: false, message: 'Soccer is closed right now.' };
    if (this.userMatch.has(from.id)) return { ok: false, message: "You're already in a match." };
    if (this.userMatch.has(to.id)) return { ok: false, message: `${to.displayName} is already playing a match.` };
    // One challenge out at a time: a new one replaces the old.
    this.uncall(from.id);
    const challenge = { id: randomUUID(), from, to, expiresAt: clock.now().getTime() + CHALLENGE_MS };
    this.challenges.set(challenge.id, challenge);
    this.send({ user: to.id }, 'soccer:challenged', { id: challenge.id, from });
    return { ok: true, challengeId: challenge.id };
  }

  answer(userId: string, challengeId: unknown, accept: unknown) {
    const challenge = typeof challengeId === 'string' ? this.challenges.get(challengeId) : undefined;
    if (!challenge || challenge.to.id !== userId) return;
    if (accept !== true) {
      this.closeChallenge(challenge, `${challenge.to.displayName} said no thanks.`, null);
      return;
    }
    const busy = [challenge.from, challenge.to].find((p) => this.userMatch.has(p.id));
    if (busy) {
      const note = `${busy.displayName} is already playing a match.`;
      this.closeChallenge(challenge, note, note);
      return;
    }
    this.closeChallenge(challenge, null, null);
    this.createMatch(challenge.from, challenge.to);
  }

  /** Take back the challenge `userId` sent, if any. */
  uncall(userId: string) {
    for (const c of this.challenges.values()) {
      if (c.from.id === userId) this.closeChallenge(c, null, `${c.from.displayName} took the challenge back.`);
    }
  }

  /** Wait at the soccer gate. The next person who waits plays you. */
  wait(socketId: string, person: ChatPersonDTO): SoccerResult {
    if (!soccerGame()) return { ok: false, message: 'Soccer is closed right now.' };
    if (this.userMatch.has(person.id)) return { ok: false, message: "You're already in a match." };
    const other = this.queue.find((q) => q.person.id !== person.id);
    if (other) {
      this.queue = this.queue.filter((q) => q.person.id !== person.id && q.person.id !== other.person.id);
      this.createMatch(other.person, person);
    } else if (!this.queue.some((q) => q.person.id === person.id)) {
      this.queue.push({ socketId, person });
      this.sendQueue('all');
    }
    return { ok: true };
  }

  unwait(socketId: string) {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.socketId !== socketId);
    if (this.queue.length !== before) this.sendQueue('all');
  }

  sendQueue(to: Target) {
    this.send(
      to,
      'soccer:queue',
      this.queue.map((q) => q.person),
    );
  }

  /** Open your match (from the soccer page), playing as `pet`. */
  join(socketId: string, person: ChatPersonDTO, matchId: unknown, pet: PetLooks): SoccerResult {
    const match = typeof matchId === 'string' ? this.matches.get(matchId) : undefined;
    const seat = match?.seats.findIndex((s) => s.person.id === person.id) ?? -1;
    if (!match || seat < 0) return { ok: false, message: 'That match is over.' };
    const s = match.seats[seat]!;
    if (s.socketId && s.socketId !== socketId) this.socketSeat.delete(s.socketId);
    Object.assign(s, { socketId, pet, joined: true, awaySince: null });
    this.socketSeat.set(socketId, { matchId: match.id, seat: seat as Seat });
    if (!match.sim && match.seats.every((x) => x.joined)) {
      match.sim = new SoccerSim(match.game.matchSeconds);
      match.startedAt = clock.now();
    }
    this.sendMatch(match);
    if (match.sim) this.send({ socket: socketId }, 'soccer:state', match.sim.state());
    return { ok: true };
  }

  input(socketId: string, x: unknown, y: unknown) {
    const at = this.playing(socketId);
    if (!at || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
    at.match.sim?.setInput(at.seat, x, y);
  }

  kick(socketId: string, aim: unknown) {
    const at = this.playing(socketId);
    if (!at?.match.sim) return;
    const a = aim as { x?: unknown; y?: unknown } | null;
    const point = a && typeof a.x === 'number' && typeof a.y === 'number' && Number.isFinite(a.x) && Number.isFinite(a.y) ? { x: a.x, y: a.y } : null;
    at.match.sim.kick(at.seat, point);
  }

  /** Walked away from the match: you lose it. */
  leave(socketId: string) {
    const at = this.playing(socketId);
    if (!at) return;
    if (at.match.sim) void this.finish(at.match, 'left', at.seat);
    else this.cancel(at.match);
  }

  /** A connection closed. */
  socketGone(socketId: string) {
    this.unwait(socketId);
    const at = this.playing(socketId);
    this.socketSeat.delete(socketId);
    if (!at) return;
    const s = at.match.seats[at.seat];
    s.socketId = null;
    s.awaySince = clock.now().getTime();
    this.sendMatch(at.match);
  }

  /** Called about 30 times a second: runs every match and sends where everything is. */
  tick(dt: number) {
    const now = clock.now().getTime();
    for (const c of this.challenges.values()) {
      if (c.expiresAt <= now) this.closeChallenge(c, `${c.to.displayName} didn't answer.`, null);
    }
    for (const match of [...this.matches.values()]) {
      if (!match.sim) {
        if (now - match.createdAt > JOIN_MS) this.cancel(match);
        continue;
      }
      const gone = match.seats.map((s) => s.awaySince !== null && now - s.awaySince > AWAY_MS);
      if (gone[0] && gone[1]) {
        this.cancel(match);
        continue;
      }
      if (gone[0] || gone[1]) {
        void this.finish(match, 'left', gone[0] ? 0 : 1);
        continue;
      }
      // Paused while someone is reconnecting.
      if (match.seats.some((s) => s.awaySince !== null)) continue;
      match.sim.step(dt);
      const state = match.sim.state();
      for (const s of match.seats) if (s.socketId) this.send({ socket: s.socketId }, 'soccer:state', state);
      if (match.sim.done) void this.finish(match, 'full_time');
    }
  }

  private playing(socketId: string) {
    const at = this.socketSeat.get(socketId);
    const match = at && this.matches.get(at.matchId);
    return match ? { match, seat: at.seat } : null;
  }

  private closeChallenge(c: Challenge, noteToSender: string | null, noteToTarget: string | null) {
    this.challenges.delete(c.id);
    this.send({ user: c.from.id }, 'soccer:challenge-closed', c.id, noteToSender);
    this.send({ user: c.to.id }, 'soccer:challenge-closed', c.id, noteToTarget);
  }

  private createMatch(a: ChatPersonDTO, b: ChatPersonDTO) {
    const game = soccerGame();
    if (!game) return;
    for (const c of [...this.challenges.values()]) {
      if ([a.id, b.id].some((id) => c.from.id === id || c.to.id === id)) this.closeChallenge(c, null, null);
    }
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.person.id !== a.id && q.person.id !== b.id);
    if (this.queue.length !== before) this.sendQueue('all');
    const match: Match = { id: randomUUID(), game, seats: [seatOf(a), seatOf(b)], sim: null, createdAt: clock.now().getTime(), startedAt: null };
    this.matches.set(match.id, match);
    for (const p of [a, b]) {
      this.userMatch.set(p.id, match.id);
      this.send({ user: p.id }, 'soccer:matched', match.id);
    }
  }

  private sendMatch(match: Match) {
    const players = match.seats.map((s) => ({
      id: s.person.id,
      displayName: s.person.displayName,
      pet: s.pet,
      here: s.socketId !== null,
    })) as SoccerMatchDTO['players'];
    match.seats.forEach((s, seat) => {
      if (!s.socketId) return;
      this.send({ socket: s.socketId }, 'soccer:match', {
        id: match.id,
        seat: seat as Seat,
        players,
        matchSeconds: match.game.matchSeconds,
        started: !!match.sim,
        awaySeconds: AWAY_MS / 1000,
      });
    });
  }

  private close(match: Match) {
    this.matches.delete(match.id);
    for (const s of match.seats) {
      if (this.userMatch.get(s.person.id) === match.id) this.userMatch.delete(s.person.id);
      if (s.socketId) this.socketSeat.delete(s.socketId);
    }
  }

  /** The match never got going (or both players left): nobody wins anything. */
  private cancel(match: Match) {
    this.close(match);
    const score = match.sim?.score ?? [0, 0];
    match.seats.forEach((s, seat) => {
      if (s.socketId) this.send({ socket: s.socketId }, 'soccer:end', { scored: score[seat]!, conceded: score[1 - seat]!, reason: 'cancelled', earned: null });
    });
  }

  private async finish(match: Match, reason: 'full_time' | 'left', leaver?: Seat) {
    this.close(match);
    const score = match.sim!.score;
    const players: SoccerMatchPlayer[] = match.seats.map((s, seat) => ({
      userId: s.person.id,
      scored: score[seat]!,
      conceded: score[1 - seat]!,
      left: seat === leaver,
      wonByForfeit: leaver !== undefined && seat !== leaver,
    }));
    let paid: Awaited<ReturnType<Payout>> | null = null;
    try {
      paid = await this.pay(match.game.id, match.startedAt ?? clock.now(), players);
    } catch (err) {
      console.error('Paying the soccer match failed:', err);
    }
    match.seats.forEach((s, seat) => {
      // The one who left has already gone (and gets nothing).
      if (!s.socketId || seat === leaver) return;
      const p = players[seat]!;
      const reward = paid?.get(p.userId);
      const end: SoccerEndDTO = {
        scored: p.scored,
        conceded: p.conceded,
        reason,
        earned: reward?.earned ?? null,
        ...(reward && { coins: reward.coins, earnedToday: reward.earnedToday, dailyCap: reward.dailyCap, capped: reward.capped }),
      };
      this.send({ socket: s.socketId }, 'soccer:end', end);
    });
  }
}
