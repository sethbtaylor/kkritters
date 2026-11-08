import type { AddressInfo } from 'node:net';
import { createServer, type Server as HttpServer } from 'node:http';
import type { ChatMessageDTO, ChatSendResult, ChatWelcomeDTO } from '@kk/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { clock } from '../src/lib/clock.ts';
import { attachChat } from '../src/realtime.ts';
import { ChatRoom } from '../src/services/chat.ts';
import { createPlayer, patchGameData } from './helpers.ts';

const kid = { id: 'u1', displayName: 'Kid' };

describe('chat rules', () => {
  it('posts trimmed messages and keeps only the last few', () => {
    patchGameData((d) => {
      d.social.chatHistorySize = 2;
      d.social.chatMinGapSeconds = 0;
    });
    const room = new ChatRoom();
    const first = room.post(kid, '  hi   there\n\neveryone  ');
    expect(first).toMatchObject({ ok: true, message: { text: 'hi there everyone', userId: 'u1', displayName: 'Kid' } });
    room.post(kid, 'two');
    room.post(kid, 'three');
    expect(room.recent().map((m) => m.text)).toEqual(['two', 'three']);
  });

  it('rejects empty, too long, and non-text messages', () => {
    patchGameData((d) => (d.social.chatMaxLength = 20));
    const room = new ChatRoom();
    expect(room.post(kid, '   ')).toMatchObject({ ok: false });
    expect(room.post(kid, 42)).toMatchObject({ ok: false });
    expect(room.post(kid, 'x'.repeat(21))).toMatchObject({ ok: false, message: expect.stringMatching(/20 characters/) });
    expect(room.recent()).toEqual([]);
  });

  it('runs the word filter and never stores blocked messages', () => {
    patchGameData((d) => (d.social.chatMinGapSeconds = 0));
    const room = new ChatRoom();
    expect(room.post(kid, 'you are a b1tch')).toMatchObject({ ok: false, message: expect.stringMatching(/kind/) });
    expect(room.post(kid, 'see coolgame.gg')).toMatchObject({ ok: false, message: expect.stringMatching(/chat messages can't include links/) });
    expect(room.post(kid, 'call 555-123-4567')).toMatchObject({ ok: false, message: expect.stringMatching(/phone/) });
    expect(room.recent()).toEqual([]);
  });

  it('makes you wait between messages and caps messages per minute', () => {
    patchGameData((d) => {
      d.social.chatMinGapSeconds = 2;
      d.social.chatPerMinute = 3;
    });
    const room = new ChatRoom();
    expect(room.post(kid, 'one').ok).toBe(true);
    expect(room.post(kid, 'too soon')).toMatchObject({ ok: false, message: expect.stringMatching(/slow down/) });
    // Someone else isn't slowed down by you.
    expect(room.post({ id: 'u2', displayName: 'Pal' }, 'hey').ok).toBe(true);
    clock.advance(2_000);
    expect(room.post(kid, 'two').ok).toBe(true);
    clock.advance(2_000);
    // Blocked messages count too.
    expect(room.post(kid, 'shit').ok).toBe(false);
    clock.advance(2_000);
    expect(room.post(kid, 'four')).toMatchObject({ ok: false, message: expect.stringMatching(/wait a minute/i) });
    clock.advance(60_000);
    expect(room.post(kid, 'back again').ok).toBe(true);
  });
});

describe('chat over sockets', () => {
  let http: HttpServer | undefined;
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.disconnect();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
    http = undefined;
  });

  async function start() {
    http = createServer(createApp({ authRateLimit: false }));
    const io = attachChat(http);
    await new Promise<void>((resolve) => http!.listen(0, resolve));
    const { port } = http.address() as AddressInfo;
    return { url: `http://localhost:${port}`, io };
  }

  function open(url: string, headers: Record<string, string>) {
    const socket = connect(url, { transports: ['websocket'], extraHeaders: headers, reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
  }

  const welcomed = (s: Socket) => new Promise<ChatWelcomeDTO>((resolve) => s.once('chat:welcome', resolve));
  const failed = (s: Socket) => new Promise<string>((resolve) => s.once('connect_error', (e) => resolve(e.message)));
  const send = (s: Socket, text: unknown) => s.emitWithAck('chat:send', text) as Promise<ChatSendResult>;

  it('needs a logged-in session and a same-site page', async () => {
    const { url } = await start();
    const me = await createPlayer();
    expect(await failed(open(url, {}))).toBe('unauthorized');
    expect(await failed(open(url, { cookie: 'kk_sid=nope' }))).toBe('unauthorized');
    const other = open(url, { cookie: `kk_sid=${me.token}`, origin: 'https://evil.example' });
    expect(await failed(other)).not.toBe('');
  });

  it('sends messages to everyone and lists who is here', async () => {
    patchGameData((d) => (d.social.chatMinGapSeconds = 0));
    const { url } = await start();
    const amy = await createPlayer('amy');
    const ben = await createPlayer('ben');

    const a = open(url, { cookie: `kk_sid=${amy.token}` });
    const aWelcome = await welcomed(a);
    expect(aWelcome.online.map((p) => p.displayName)).toEqual(['amy']);

    const b = open(url, { cookie: `kk_sid=${ben.token}` });
    const bWelcome = await welcomed(b);
    expect(bWelcome.online.map((p) => p.displayName)).toEqual(['amy', 'ben']);

    const arrived = new Promise<ChatMessageDTO>((resolve) => b.once('chat:message', resolve));
    expect(await send(a, 'hello ben')).toEqual({ ok: true });
    expect(await arrived).toMatchObject({ userId: amy.id, displayName: 'amy', text: 'hello ben' });

    expect(await send(a, 'damn')).toMatchObject({ ok: false });

    // Someone joining later sees the history.
    const late = open(url, { cookie: `kk_sid=${ben.token}` });
    expect((await welcomed(late)).messages.map((m) => m.text)).toEqual(['hello ben']);
  });
});
