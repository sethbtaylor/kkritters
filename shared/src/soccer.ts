// Pet Soccer's pitch, shared by the browser (which draws it) and the server (which runs
// 2-player matches). Units are pixels of the 960x560 canvas.
import type { ChatPersonDTO, TownWalkerDTO } from './api.ts';

/** The minigame (in minigames.json) whose rules and coins 2-player matches use. */
export const SOCCER_GAME_ID = 'pet_soccer';

export const SOCCER = {
  W: 960,
  H: 560,
  /** The pitch. Feet and ball stay inside it; the big top margin leaves room for upright pets. */
  PL: 70,
  PR: 960 - 70,
  PT: 96,
  PB: 560 - 24,
  CX: 480,
  CY: (96 + 536) / 2,
  GOAL_HALF: 84,
  GOAL_DEPTH: 42,
  POST_R: 6,
  BALL_R: 12,
  /** A pet's body, as a circle around its feet. */
  PET_R: 24,
  PET_SIZE: 78,
  KEEPER_R: 20,
  KEEPER_X: 16,
};

// ---- 2-player matches (over the town Socket.io connection) ----

export type SoccerPhase = 'waiting' | 'countdown' | 'play' | 'goal' | 'over';

/** Someone asking you to play. */
export interface SoccerChallengeDTO {
  id: string;
  from: ChatPersonDTO;
}

/** What a player in a match looks like. */
export interface SoccerPlayerDTO {
  id: string;
  displayName: string;
  /** Null until they open the match. */
  pet: TownWalkerDTO['pet'] | null;
  /** Has the match open right now. False before they arrive, or after their tab closed (they get a few seconds to come back). */
  here: boolean;
}

/** Sent when you join a match, and again when someone arrives or leaves. */
export interface SoccerMatchDTO {
  id: string;
  /** Seat 0 attacks the right goal, seat 1 the left. Your page flips the pitch so you always attack right. */
  seat: 0 | 1;
  players: [SoccerPlayerDTO, SoccerPlayerDTO];
  matchSeconds: number;
  /** Both players have arrived and the match is on. */
  started: boolean;
  /** Seconds a player who lost connection has to come back before they lose the match. */
  awaySeconds: number;
}

/**
 * The match, about 30 times a second. Pets are [x, y, facing, moving, kicking] for seat 0,
 * seat 1, seat 0's goalie, seat 1's goalie. Ball is [x, y, z, spin].
 */
export interface SoccerStateDTO {
  phase: SoccerPhase;
  /** Seconds left of the countdown or goal pause. */
  pause: number;
  clock: number;
  score: [number, number];
  scorer: 0 | 1 | null;
  pets: [number, number, number, number, number][];
  ball: [number, number, number, number];
}

export interface SoccerEndDTO {
  scored: number;
  conceded: number;
  /** 'left' = the other player left, so you win. 'cancelled' = the match never started. */
  reason: 'full_time' | 'left' | 'cancelled';
  /** Coins you got for it (null while not paid, e.g. cancelled). */
  earned: number | null;
  coins?: number;
  earnedToday?: number;
  dailyCap?: number;
  capped?: boolean;
}

export type SoccerResult = { ok: true } | { ok: false; message: string };

export interface SoccerServerEvents {
  'soccer:challenged': (challenge: SoccerChallengeDTO) => void;
  /** A challenge you sent or got is over: said no, took it back, timed out, or turned into a match. */
  'soccer:challenge-closed': (id: string, note: string | null) => void;
  /** Go to the soccer page and join this match. */
  'soccer:matched': (matchId: string) => void;
  /** Who is waiting at the soccer gate for a player. */
  'soccer:queue': (waiting: ChatPersonDTO[]) => void;
  'soccer:match': (match: SoccerMatchDTO) => void;
  'soccer:state': (state: SoccerStateDTO) => void;
  'soccer:end': (end: SoccerEndDTO) => void;
}

export interface SoccerClientEvents {
  /** Ask someone (by user id) to play. */
  'soccer:challenge': (userId: unknown, reply: (result: SoccerResult & { challengeId?: string }) => void) => void;
  'soccer:answer': (challengeId: unknown, accept: unknown) => void;
  /** Take back the challenge you sent. */
  'soccer:uncall': () => void;
  /** Wait at the gate for anyone who wants to play. */
  'soccer:wait': (reply: (result: SoccerResult) => void) => void;
  'soccer:unwait': () => void;
  /** Ask who is waiting (the answer comes as 'soccer:queue'). */
  'soccer:look': () => void;
  /** Join your match from the soccer page, playing as this pet. */
  'soccer:join': (matchId: unknown, petId: unknown, reply: (result: SoccerResult) => void) => void;
  /** Which way you're running: x and y between -1 and 1, already in the server's (unflipped) pitch. */
  'soccer:input': (x: unknown, y: unknown) => void;
  /** Kick now. `aim` is a point on the pitch for tap-to-kick, or null to kick the way you're running. */
  'soccer:kick': (aim: unknown) => void;
  /** Leave the match (you lose it). */
  'soccer:leave': () => void;
}
