// Socket.io for town: lobby chat, who's walking around where, 2-player soccer, and the Park easel (namespace /paint). Logs in with the same
// session cookie as the API and only accepts connections from this site's own pages.
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type {
  ChatClientEvents,
  ChatPersonDTO,
  ChatServerEvents,
  FashionClientEvents,
  FashionResult,
  FashionServerEvents,
  PaintClientEvents,
  PaintResult,
  PaintServerEvents,
} from '@kk/shared';
import { Server, type Namespace, type Socket } from 'socket.io';
import { resolveSession, SESSION_COOKIE } from './auth/sessions.ts';
import { getGameData } from './gameData.ts';
import { ChatRoom } from './services/chat.ts';
import { FashionShow, payFashionShow } from './services/fashion.ts';
import { PaintStudio, payPaintingRound } from './services/painting.ts';
import { MIN_MOVE_GAP_MS, ownsRide, petLooks, readMove, TownPresence, type PetLooks } from './services/presence.ts';
import { paySoccerMatch } from './services/minigames.ts';
import { SoccerArena, type Payout, type Send } from './services/soccerArena.ts';

/** How often 2-player soccer matches run a step and send where everything is. */
const SOCCER_TICK_MS = 33;
/** Ignore steering sent faster than this. */
const SOCCER_INPUT_GAP_MS = 15;

interface SocketData {
  token: string;
  person: ChatPersonDTO;
}

const LOBBY = 'lobby';
const areaRoom = (area: string) => `area:${area}`;
const userRoom = (id: string) => `user:${id}`;

function readCookie(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Same-origin only: another site's page can't open a chat connection as you. */
function sameOrigin(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true; // not a browser page (tests, curl); the cookie check still applies
  // Behind a proxy (TRUST_PROXY=1) the public host may only be in X-Forwarded-Host.
  const forwarded = process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-host'] ?? '').split(',')[0]?.trim() : '';
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || (!!forwarded && host === forwarded);
  } catch {
    return false;
  }
}

async function authenticate(socket: Socket<never, never, never, SocketData>, next: (err?: Error) => void) {
  const token = readCookie(socket.request.headers.cookie, SESSION_COOKIE);
  const session = token ? await resolveSession(token).catch(() => null) : null;
  if (!token || !session) return next(new Error('unauthorized'));
  socket.data = { token, person: { id: session.user.id, displayName: session.user.displayName } };
  next();
}

export function attachChat(
  http: HttpServer,
  room = new ChatRoom(),
  studio = new PaintStudio(),
  presence = new TownPresence(),
  soccerPay: Payout = paySoccerMatch,
  show = new FashionShow(),
) {
  const io = new Server<ChatClientEvents, ChatServerEvents, Record<string, never>, SocketData>(http, {
    serveClient: false,
    maxHttpBufferSize: 4_000,
    allowRequest: (req, done) => done(null, sameOrigin(req)),
  });

  // user id -> how many tabs they have open, for the "who's here" list.
  const online = new Map<string, { person: ChatPersonDTO; sockets: number }>();
  const onlineList = () => [...online.values()].map((o) => o.person).sort((a, b) => a.displayName.localeCompare(b.displayName));

  io.use(authenticate);

  const send: Send = (to, event, ...args) => {
    const room = to === 'all' ? LOBBY : 'user' in to ? userRoom(to.user) : to.socket;
    (io.to(room).emit as (e: string, ...a: unknown[]) => void)(event, ...args);
  };
  const arena = new SoccerArena(send, soccerPay);
  let lastTick = Date.now();
  const soccerTimer = setInterval(() => {
    const now = Date.now();
    arena.tick(Math.min(0.1, (now - lastTick) / 1000));
    lastTick = now;
  }, SOCCER_TICK_MS);
  soccerTimer.unref();
  http.on('close', () => clearInterval(soccerTimer));

  io.on('connection', (socket) => {
    const { person } = socket.data;
    socket.join(LOBBY);
    socket.join(userRoom(person.id));
    const entry = online.get(person.id);
    if (entry) entry.sockets++;
    else online.set(person.id, { person, sockets: 1 });

    socket.emit('chat:welcome', { messages: room.recent(), online: onlineList(), maxLength: getGameData().social.chatMaxLength });
    io.to(LOBBY).emit('chat:online', onlineList());

    socket.on('chat:send', async (text, reply) => {
      const respond = typeof reply === 'function' ? reply : () => {};
      // Logged out (or the session expired) since connecting: hang up.
      const session = await resolveSession(socket.data.token).catch(() => null);
      if (!session) {
        respond({ ok: false, message: 'Please log in again to chat.' });
        socket.disconnect(true);
        return;
      }
      const result = room.post(person, text);
      if (!result.ok) return respond(result);
      io.to(LOBBY).emit('chat:message', result.message);
      respond({ ok: true });
    });

    // Walking around town. Each area (the street, or a place) is its own room, so you only
    // hear about people where you are. Only the walker's own pet and rides can be shown.
    let area: string | null = null;
    let lastMove = 0;
    let looks: { petId: string; pet: PetLooks } | null = null;
    const rides = new Map<string, boolean>();
    let busy = false;
    const leaveTown = () => {
      const left = presence.leave(socket.id, person.id);
      if (left) io.to(areaRoom(left)).emit('town:gone', person.id);
      if (area) void socket.leave(areaRoom(area));
      area = null;
    };

    socket.on('town:move', async (input) => {
      const move = readMove(input);
      const now = Date.now();
      if (!move || busy || now - lastMove < MIN_MOVE_GAP_MS) return;
      lastMove = now;
      if (looks?.petId !== move.petId || (move.rideId && !rides.has(move.rideId))) {
        busy = true;
        try {
          if (looks?.petId !== move.petId) {
            const pet = await petLooks(person.id, move.petId);
            looks = pet ? { petId: move.petId, pet } : null;
          }
          if (move.rideId && !rides.has(move.rideId)) rides.set(move.rideId, await ownsRide(person.id, move.rideId));
        } catch {
          looks = null;
        } finally {
          busy = false;
        }
      }
      if (!looks || !socket.connected) return;
      if (move.rideId && !rides.get(move.rideId)) move.rideId = null;

      if (move.area !== area) {
        if (area) void socket.leave(areaRoom(area));
        area = move.area;
        void socket.join(areaRoom(area));
        socket.emit('town:walkers', area, presence.list(area).filter((w) => w.userId !== person.id));
      }
      // Walked somewhere else (maybe in another tab): the people in the old area stop seeing you.
      const before = presence.areaOf(person.id);
      const walker = presence.move(socket.id, person, looks.pet, move);
      if (before && before !== move.area) io.to(areaRoom(before)).emit('town:gone', person.id);
      socket.to(areaRoom(move.area)).emit('town:walker', walker);
    });
    socket.on('town:leave', leaveTown);

    // 2-player soccer. Replies are optional, so a missing callback can't crash anything.
    const answer = (reply: unknown) => (typeof reply === 'function' ? reply : () => {}) as (r: unknown) => void;
    socket.on('soccer:challenge', (userId, reply) => {
      const to = typeof userId === 'string' ? online.get(userId)?.person ?? null : null;
      answer(reply)(arena.challenge(person, to));
    });
    socket.on('soccer:answer', (id, accept) => arena.answer(person.id, id, accept));
    socket.on('soccer:uncall', () => arena.uncall(person.id));
    socket.on('soccer:wait', (reply) => answer(reply)(arena.wait(socket.id, person)));
    socket.on('soccer:unwait', () => arena.unwait(socket.id));
    socket.on('soccer:look', () => arena.sendQueue({ socket: socket.id }));
    socket.on('soccer:join', async (matchId, petId, reply) => {
      const respond = answer(reply);
      const pet = typeof petId === 'string' && petId.length <= 40 ? await petLooks(person.id, petId).catch(() => null) : null;
      if (!pet) return respond({ ok: false, message: 'Pick one of your own pets to play.' });
      if (!socket.connected) return;
      respond(arena.join(socket.id, person, matchId, pet));
    });
    let lastInput = 0;
    socket.on('soccer:input', (x, y) => {
      const now = Date.now();
      if (now - lastInput < SOCCER_INPUT_GAP_MS) return;
      lastInput = now;
      arena.input(socket.id, x, y);
    });
    socket.on('soccer:kick', (aim) => arena.kick(socket.id, aim));
    socket.on('soccer:leave', () => arena.leave(socket.id));

    socket.on('disconnect', () => {
      const e = online.get(person.id);
      if (e && --e.sockets <= 0) online.delete(person.id);
      io.to(LOBBY).emit('chat:online', onlineList());
      leaveTown();
      arena.socketGone(socket.id);
      // Closed every tab: a challenge they sent can't be played anymore.
      if (!online.has(person.id)) arena.uncall(person.id);
    });
  });

  const stopPainting = attachPainting(io.of('/paint'), studio);
  http.on('close', stopPainting);
  const stopFashion = attachFashion(io.of('/fashion'), show);
  http.on('close', stopFashion);

  return io;
}

type PaintNamespace = Namespace<PaintClientEvents, PaintServerEvents, Record<string, never>, SocketData>;

/** The Park easel. Returns a function that stops its timer. */
function attachPainting(nsp: PaintNamespace, studio: PaintStudio) {
  nsp.use(authenticate);
  // user id -> open tabs, so a painter who closes one of two tabs stays at the easel.
  const tabs = new Map<string, number>();
  studio.isOnline = (id) => tabs.has(id);
  // The round whose paintings everyone has been sent.
  let galleryShown: string | null = null;

  const broadcast = () => {
    for (const s of nsp.sockets.values()) s.emit('paint:state', studio.state(s.data.person.id));
  };
  // After anything that others can see: new paintings, everyone's state, and coins once a round ends.
  const sync = () => {
    const gallery = studio.gallery();
    if (gallery && gallery.roundId !== galleryShown) {
      galleryShown = gallery.roundId;
      nsp.emit('paint:gallery', gallery);
    }
    broadcast();
    const round = studio.takePayout();
    if (round) {
      payPaintingRound(round)
        .then((rewards) => {
          studio.setRewards(round.roundId, rewards);
          broadcast();
        })
        .catch((err) => console.error('Paying the painting round failed:', err));
    }
  };

  const timer = setInterval(() => studio.tick() && sync(), 500);
  timer.unref();

  nsp.on('connection', (socket) => {
    const { person } = socket.data;
    tabs.set(person.id, (tabs.get(person.id) ?? 0) + 1);
    socket.emit('paint:rules', studio.rulesDTO());
    const gallery = studio.gallery();
    if (gallery) socket.emit('paint:gallery', gallery);
    socket.emit('paint:state', studio.state(person.id));

    // `others`: whether everyone else needs to hear about it (a brush stroke only matters to you).
    const on = (event: keyof PaintClientEvents, others: boolean, act: (arg: unknown) => PaintResult | Promise<PaintResult>) => {
      socket.on(event, async (...args: unknown[]) => {
        const reply = args.at(-1);
        const respond = typeof reply === 'function' ? (reply as (r: PaintResult) => void) : () => {};
        try {
          const result = await act(args.length > 1 ? args[0] : undefined);
          respond(result);
          if (result.ok && others) sync();
        } catch (err) {
          console.error(`Painting ${event} failed:`, err);
          respond({ ok: false, message: 'Something went wrong. Try again.' });
        }
      });
    };

    on('paint:join', true, async () => {
      // Logged out since connecting: hang up.
      if (!(await resolveSession(socket.data.token).catch(() => null))) {
        socket.disconnect(true);
        return { ok: false, message: 'Please log in again to paint.' };
      }
      return studio.join(person);
    });
    on('paint:leave', true, () => studio.leave(person.id));
    on('paint:start', true, () => studio.start(person.id));
    on('paint:stroke', false, (stroke) => studio.stroke(person.id, stroke));
    on('paint:undo', false, () => studio.undo(person.id));
    on('paint:clear', false, () => studio.clear(person.id));
    on('paint:done', true, () => studio.done(person.id));
    on('paint:vote', true, (entryId) => studio.vote(person.id, entryId));

    socket.on('disconnect', () => {
      const left = (tabs.get(person.id) ?? 1) - 1;
      if (left > 0) return void tabs.set(person.id, left);
      tabs.delete(person.id);
      // Walked away from the easel between rounds: free the spot. (Mid-round, the painting stays in.)
      if (studio.phase === 'lobby' && studio.leave(person.id).ok) broadcast();
    });
  });

  return () => clearInterval(timer);
}

type FashionNamespace = Namespace<FashionClientEvents, FashionServerEvents, Record<string, never>, SocketData>;

/** The Fashion Show. Returns a function that stops its timer. */
function attachFashion(nsp: FashionNamespace, show: FashionShow) {
  nsp.use(authenticate);
  const tabs = new Map<string, number>();
  show.isOnline = (id) => tabs.has(id);

  const broadcast = () => {
    for (const s of nsp.sockets.values()) s.emit('fashion:state', show.state(s.data.person.id));
  };
  // After anything others can see; and once a show ends, pay everyone.
  const sync = () => {
    broadcast();
    const finished = show.takePayout();
    if (finished) {
      payFashionShow(finished)
        .then((rewards) => {
          show.setRewards(finished.showId, rewards);
          broadcast();
        })
        .catch((err) => console.error('Paying the fashion show failed:', err));
    }
  };

  const timer = setInterval(() => show.tick() && sync(), 500);
  timer.unref();

  nsp.on('connection', (socket) => {
    const { person } = socket.data;
    tabs.set(person.id, (tabs.get(person.id) ?? 0) + 1);
    socket.emit('fashion:rules', show.rulesDTO());
    socket.emit('fashion:state', show.state(person.id));

    const on = (event: keyof FashionClientEvents, act: (arg: unknown) => FashionResult | Promise<FashionResult>) => {
      socket.on(event, async (...args: unknown[]) => {
        const reply = args.at(-1);
        const respond = typeof reply === 'function' ? (reply as (r: FashionResult) => void) : () => {};
        try {
          const result = await act(args.length > 1 ? args[0] : undefined);
          respond(result);
          if (result.ok) sync();
        } catch (err) {
          console.error(`Fashion ${event} failed:`, err);
          respond({ ok: false, message: 'Something went wrong. Try again.' });
        }
      });
    };

    on('fashion:join', async (petId) => {
      // Logged out since connecting: hang up.
      if (!(await resolveSession(socket.data.token).catch(() => null))) {
        socket.disconnect(true);
        return { ok: false, message: 'Please log in again.' };
      }
      const pet = typeof petId === 'string' && petId.length <= 40 ? await petLooks(person.id, petId).catch(() => null) : null;
      if (!pet) return { ok: false, message: 'Pick one of your own pets to be your model.' };
      return show.join(person, pet);
    });
    on('fashion:leave', () => show.leave(person.id));
    on('fashion:start', () => show.start(person.id));
    on('fashion:dress', (outfit) => show.dress(person.id, outfit));
    on('fashion:ready', () => show.ready(person.id));
    on('fashion:walk', (taps) => show.walk(person.id, taps));

    socket.on('disconnect', () => {
      const left = (tabs.get(person.id) ?? 1) - 1;
      if (left > 0) return void tabs.set(person.id, left);
      tabs.delete(person.id);
      // Walked out before the show started: free the spot. (Mid-show, the look stays in.)
      if (show.phase === 'lobby' && show.leave(person.id).ok) broadcast();
    });
  });

  return () => clearInterval(timer);
}
