// The lobby chat's rules: who may say what, and how often. No sockets in here, so it is
// easy to test; server/src/realtime.ts connects it to Socket.io.
// Messages are kept in memory only (the last chatHistorySize), so a restart clears the chat.
import { randomUUID } from 'node:crypto';
import type { ChatMessageDTO, ChatPersonDTO } from '@kk/shared';
import { getGameData } from '../gameData.ts';
import { clock, MINUTE_MS } from '../lib/clock.ts';
import { findTextProblem } from '../lib/textFilter.ts';

export type PostResult = { ok: true; message: ChatMessageDTO } | { ok: false; message: string };

const CHAT_TEXT = { many: 'chat messages', one: 'message' };

export class ChatRoom {
  private history: ChatMessageDTO[] = [];
  /** Recent send times per user, newest last, trimmed to the last minute. */
  private sends = new Map<string, number[]>();

  recent(): ChatMessageDTO[] {
    return [...this.history];
  }

  post(user: ChatPersonDTO, raw: unknown): PostResult {
    const { social } = getGameData();
    if (typeof raw !== 'string') return { ok: false, message: 'Type a message first.' };
    // Squash runs of spaces and newlines so one message can't fill the whole chat box.
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return { ok: false, message: 'Type a message first.' };
    if (text.length > social.chatMaxLength) {
      return { ok: false, message: `Chat messages can be at most ${social.chatMaxLength} characters.` };
    }

    const now = clock.now().getTime();
    const times = (this.sends.get(user.id) ?? []).filter((t) => now - t < MINUTE_MS);
    const last = times.at(-1);
    if (last !== undefined && now - last < social.chatMinGapSeconds * 1000) {
      return { ok: false, message: 'Whoa, slow down a little!' };
    }
    if (times.length >= social.chatPerMinute) {
      return { ok: false, message: 'You are chatting really fast! Wait a minute, then try again.' };
    }

    const problem = findTextProblem(text, social, CHAT_TEXT);
    // A blocked message still counts toward the limit, so nobody can hammer the filter.
    times.push(now);
    this.sends.set(user.id, times);
    if (problem) return { ok: false, message: problem };

    const message: ChatMessageDTO = {
      id: randomUUID(),
      userId: user.id,
      displayName: user.displayName,
      text,
      sentAt: new Date(now).toISOString(),
    };
    this.history.push(message);
    if (this.history.length > social.chatHistorySize) this.history.splice(0, this.history.length - social.chatHistorySize);
    return { ok: true, message };
  }
}
