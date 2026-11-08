// 2-player soccer over the town connection (lib/chat.ts binds its socket here): challenges,
// waiting at the soccer gate, and the match you're in. The server runs the match; this sends
// which way you're running and when you kick, and keeps the last few match states it sent.
import { useSyncExternalStore } from 'react';
import type {
  ChatClientEvents,
  ChatPersonDTO,
  ChatServerEvents,
  SoccerChallengeDTO,
  SoccerEndDTO,
  SoccerMatchDTO,
  SoccerStateDTO,
} from '@kk/shared';
import type { Socket } from 'socket.io-client';

type TownSocket = Socket<ChatServerEvents, ChatClientEvents>;

export interface SoccerLinkState {
  /** Players asking you to play. */
  incoming: SoccerChallengeDTO[];
  /** The challenge you sent, while you wait for an answer. */
  outgoing: { id: string; userId: string; name: string } | null;
  /** Who's waiting at the soccer gate. */
  queue: ChatPersonDTO[];
  /** You're one of them. */
  waiting: boolean;
  /** A match was just made: go play it. Cleared once the page has moved there. */
  matchedId: string | null;
  match: SoccerMatchDTO | null;
  end: SoccerEndDTO | null;
  /** Something to tell the player (a challenge was declined...). `n` changes each time. */
  note: { text: string; n: number } | null;
}

export interface SoccerFrame {
  state: SoccerStateDTO;
  /** performance.now() when it arrived. */
  at: number;
}

const FRAMES_KEPT = 6;

class SoccerLink {
  private socket: TownSocket | null = null;
  private listeners = new Set<() => void>();
  /** The match this tab has open, so a dropped connection can join it again. */
  private joined: { matchId: string; petId: string } | null = null;
  private noteCount = 0;
  /** Latest match states, oldest first. Outside React state: they arrive 30 times a second. */
  frames: SoccerFrame[] = [];
  state: SoccerLinkState = { incoming: [], outgoing: null, queue: [], waiting: false, matchedId: null, match: null, end: null, note: null };

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(patch: Partial<SoccerLinkState> | ((s: SoccerLinkState) => Partial<SoccerLinkState>)) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    for (const fn of this.listeners) fn();
  }
  private tell(text: string | null) {
    if (text) this.set({ note: { text, n: ++this.noteCount } });
  }

  /** Called by the town connection for each new socket. */
  bind(socket: TownSocket) {
    this.socket = socket;
    socket.on('connect', () => {
      if (this.joined) void this.join(this.joined.matchId, this.joined.petId);
    });
    socket.on('disconnect', () => this.set({ incoming: [], outgoing: null, waiting: false }));
    socket.on('soccer:challenged', (c) => this.set((s) => ({ incoming: [...s.incoming.filter((x) => x.from.id !== c.from.id), c] })));
    socket.on('soccer:challenge-closed', (id, note) => {
      this.set((s) => ({ incoming: s.incoming.filter((c) => c.id !== id), outgoing: s.outgoing?.id === id ? null : s.outgoing }));
      this.tell(note);
    });
    socket.on('soccer:matched', (matchId) => this.set({ matchedId: matchId, waiting: false, outgoing: null, incoming: [] }));
    socket.on('soccer:queue', (queue) => this.set({ queue }));
    socket.on('soccer:match', (match) => {
      if (match.id === this.joined?.matchId) this.set({ match });
    });
    socket.on('soccer:state', (state) => {
      this.frames.push({ state, at: performance.now() });
      if (this.frames.length > FRAMES_KEPT) this.frames.shift();
    });
    socket.on('soccer:end', (end) => {
      this.joined = null;
      this.set({ end });
    });
  }

  unbind() {
    this.socket = null;
    this.set({ incoming: [], outgoing: null, waiting: false, queue: [] });
  }

  private get live() {
    return this.socket?.connected ? this.socket : null;
  }

  /** Resolves to null when sent, or why it wasn't. */
  challenge = async (userId: string, name: string) => {
    const socket = this.live;
    if (!socket) return 'Not connected right now. Try again in a moment.';
    try {
      const res = await socket.timeout(5_000).emitWithAck('soccer:challenge', userId);
      if (!res.ok) return res.message;
      this.set({ outgoing: { id: res.challengeId!, userId, name } });
      return null;
    } catch {
      return 'That challenge did not go through. Try again.';
    }
  };

  answer = (id: string, accept: boolean) => {
    this.live?.emit('soccer:answer', id, accept);
    this.set((s) => ({ incoming: s.incoming.filter((c) => c.id !== id) }));
  };

  uncall = () => {
    this.live?.emit('soccer:uncall');
    this.set({ outgoing: null });
  };

  wait = async () => {
    const socket = this.live;
    if (!socket) return 'Not connected right now. Try again in a moment.';
    try {
      const res = await socket.timeout(5_000).emitWithAck('soccer:wait');
      if (!res.ok) return res.message;
      // If someone was already waiting, 'soccer:matched' arrived first.
      if (!this.state.matchedId) this.set({ waiting: true });
      return null;
    } catch {
      return 'That did not go through. Try again.';
    }
  };

  unwait = () => {
    this.live?.emit('soccer:unwait');
    this.set({ waiting: false });
  };

  look = () => this.live?.emit('soccer:look');

  /** The page has moved to the match, so stop pointing it there. */
  takeMatched = () => this.set({ matchedId: null });

  join = async (matchId: string, petId: string) => {
    if (this.joined?.matchId !== matchId) {
      this.frames = [];
      this.set({ match: null, end: null });
    }
    this.joined = { matchId, petId };
    const socket = this.live;
    // Not connected yet: the 'connect' handler joins.
    if (!socket) return null;
    try {
      const res = await socket.timeout(5_000).emitWithAck('soccer:join', matchId, petId);
      if (res.ok) return null;
      this.joined = null;
      return res.message;
    } catch {
      return null; // the next reconnect tries again
    }
  };

  input = (x: number, y: number) => this.live?.volatile.emit('soccer:input', x, y);
  kick = (aim: { x: number; y: number } | null) => this.live?.emit('soccer:kick', aim);

  /** Leave the match you're in (you lose it), or forget a finished one. */
  leave = () => {
    if (this.joined && !this.state.end) this.live?.emit('soccer:leave');
    this.joined = null;
    this.frames = [];
    this.set({ match: null, end: null });
  };
}

export const soccerLink = new SoccerLink();

export function useSoccerLink() {
  return useSyncExternalStore(soccerLink.subscribe, soccerLink.getState);
}
