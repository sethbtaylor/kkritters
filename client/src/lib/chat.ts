// The live connection for town: the lobby chat and who's walking around where. One connection
// is shared by the street and every place, and stays open for a moment after you leave a page,
// so walking through a door doesn't hang up and dial again. The server checks every chat
// message (filter, speed limit) and every move; this only shows what it sends back.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ChatClientEvents, ChatMessageDTO, ChatPersonDTO, ChatServerEvents, TownSpot, TownWalkerDTO } from '@kk/shared';
import { io, type Socket } from 'socket.io-client';
import { soccerLink } from './soccer.ts';

export type ChatStatus = 'connecting' | 'live' | 'offline';

/** How long a new message floats over the sender's pet. */
const BUBBLE_MS = 6_000;
/** Most messages kept on screen. */
const KEEP = 100;
/** Keep the connection this long after the last town page closes (e.g. while walking through a door). */
const LINGER_MS = 4_000;

interface ChatState {
  status: ChatStatus;
  messages: ChatMessageDTO[];
  online: ChatPersonDTO[];
  maxLength: number;
  /** user id -> what they just said, for speech bubbles. */
  bubbles: Record<string, string>;
}

export interface LobbyChat extends ChatState {
  /** Resolves to null when sent, or the reason it wasn't. */
  send: (text: string) => Promise<string | null>;
  /** Everyone else in the area you're in right now. */
  walkers: WalkerStore;
  /** Tell everyone in `area` where your pet is. */
  move: (move: TownSpot & { area: string; petId: string }) => void;
}

/**
 * Live positions change many times a second, so they live outside React state: only the
 * components that draw walkers subscribe, and the rest of the page doesn't re-render.
 */
export class WalkerStore {
  private walkers = new Map<string, TownWalkerDTO>();
  private listeners = new Set<() => void>();
  get = () => this.walkers;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  update(change: (next: Map<string, TownWalkerDTO>) => void) {
    const next = new Map(this.walkers);
    change(next);
    this.walkers = next;
    for (const fn of this.listeners) fn();
  }
}

class TownConnection {
  private socket: Socket<ChatServerEvents, ChatClientEvents> | null = null;
  private users = 0;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private bubbleTimers = new Set<ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  /** The area we last told the server about, so moves for another area clear the old walkers. */
  private area: string | null = null;
  readonly walkers = new WalkerStore();
  state: ChatState = { status: 'connecting', messages: [], online: [], maxLength: 140, bubbles: {} };

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(patch: Partial<ChatState> | ((s: ChatState) => Partial<ChatState>)) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    for (const fn of this.listeners) fn();
  }

  /** A town page opened. Returns the function to call when it closes. */
  acquire() {
    this.users++;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    if (!this.socket) this.connect();
    return () => {
      if (--this.users > 0) return;
      this.closeTimer = setTimeout(() => this.close(), LINGER_MS);
    };
  }

  private connect() {
    const socket: Socket<ChatServerEvents, ChatClientEvents> = io({ withCredentials: true });
    this.socket = socket;
    soccerLink.bind(socket);
    this.set({ status: 'connecting' });
    socket.on('connect', () => this.set({ status: 'live' }));
    socket.on('disconnect', () => {
      this.set({ status: socket.active ? 'connecting' : 'offline' });
      this.area = null;
      this.walkers.update((w) => w.clear());
    });
    socket.on('connect_error', () => this.set({ status: socket.active ? 'connecting' : 'offline' }));
    // Sent on every (re)connect, so it replaces what we had instead of doubling it.
    socket.on('chat:welcome', (w) => this.set({ messages: w.messages.slice(-KEEP), online: w.online, maxLength: w.maxLength }));
    socket.on('chat:online', (online) => this.set({ online }));
    socket.on('chat:message', (m) => {
      this.set((s) => ({ messages: [...s.messages, m].slice(-KEEP), bubbles: { ...s.bubbles, [m.userId]: m.text } }));
      const t = setTimeout(() => {
        this.bubbleTimers.delete(t);
        this.set((s) => {
          if (s.bubbles[m.userId] !== m.text) return {};
          const { [m.userId]: _gone, ...rest } = s.bubbles;
          return { bubbles: rest };
        });
      }, BUBBLE_MS);
      this.bubbleTimers.add(t);
    });
    socket.on('town:walkers', (area, list) => {
      if (area !== this.area) return;
      this.walkers.update((w) => {
        w.clear();
        for (const x of list) w.set(x.userId, x);
      });
    });
    socket.on('town:walker', (x) => {
      if (x.area === this.area) this.walkers.update((w) => void w.set(x.userId, x));
    });
    socket.on('town:gone', (id) => this.walkers.update((w) => void w.delete(id)));
  }

  private close() {
    this.closeTimer = null;
    for (const t of this.bubbleTimers) clearTimeout(t);
    this.bubbleTimers.clear();
    this.socket?.disconnect();
    this.socket = null;
    soccerLink.unbind();
    this.area = null;
    this.walkers.update((w) => w.clear());
    this.set({ status: 'connecting', bubbles: {} });
  }

  send = async (text: string) => {
    const socket = this.socket;
    if (!socket?.connected) return 'The chat is not connected right now.';
    try {
      const result = await socket.timeout(5_000).emitWithAck('chat:send', text);
      return result.ok ? null : result.message;
    } catch {
      return 'That message did not go through. Try again.';
    }
  };

  // volatile: if the connection is busy, skip this one; the next move replaces it anyway.
  move = (move: TownSpot & { area: string; petId: string }) => {
    if (move.area !== this.area) {
      this.area = move.area;
      this.walkers.update((w) => w.clear());
    }
    const socket = this.socket;
    if (socket?.connected) socket.volatile.emit('town:move', move);
  };

  /** Left this area's page (to go home, play a game...). */
  leave = (area: string) => {
    if (this.area !== area) return;
    this.area = null;
    this.walkers.update((w) => w.clear());
    if (this.socket?.connected) this.socket.emit('town:leave');
  };
}

const town = new TownConnection();

/** The town connection. `enabled` false doesn't connect. */
export function useLobbyChat(enabled: boolean): LobbyChat {
  useEffect(() => (enabled ? town.acquire() : undefined), [enabled]);
  const state = useSyncExternalStore(town.subscribe, town.getState);
  const send = useCallback((text: string) => town.send(text), []);
  return { ...state, send, walkers: town.walkers, move: town.move };
}

/** Call from a town page for `area`, so others stop seeing you there as soon as it closes. */
export function useLeaveAreaOnClose(area: string) {
  useEffect(() => () => town.leave(area), [area]);
}
