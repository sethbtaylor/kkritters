import type { AddressInfo } from 'node:net';
import { createServer, type Server as HttpServer } from 'node:http';
import type { TownWalkerDTO } from '@kk/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { attachChat } from '../src/realtime.ts';
import { readMove, TownPresence } from '../src/services/presence.ts';
import { adoptPet } from '../src/services/pets.ts';
import { createPlayer } from './helpers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('town moves', () => {
  it('accepts sensible moves and clamps or rejects the rest', () => {
    expect(readMove({ area: 'park', petId: 'p1', x: 3.456, y: 2, facing: -1, moving: true })).toEqual({ area: 'park', petId: 'p1', x: 3.46, y: 2, facing: -1, moving: true, rideId: null, alt: 0, seat: null });
    // Rooms are small; a ride only counts on the street.
    expect(readMove({ area: 'park', petId: 'p1', x: -5, y: 9999, facing: 7, rideId: 'vehicle.go_kart', alt: 50 })).toMatchObject({ x: 0, y: 40, facing: 1, moving: false, rideId: null, alt: 0, seat: null });
    expect(readMove({ area: 'street', petId: 'p1', x: 42, y: 13.5, rideId: 'copter', alt: 1.4 })).toMatchObject({ x: 42, y: 13.5, rideId: 'copter', alt: 1.4 });
    expect(readMove({ area: 'street', petId: 'p1', x: 1e9, y: 1e9, rideId: 'copter', alt: 99 })).toMatchObject({ x: 200, y: 200, alt: 5 });
    // A Ferris wheel seat, only on the street; riding the wheel means not driving.
    expect(readMove({ area: 'street', petId: 'p1', x: 30, y: 31, seat: 3, rideId: 'copter', alt: 1 })).toMatchObject({ seat: 3, rideId: null, alt: 0 });
    expect(readMove({ area: 'street', petId: 'p1', x: 30, y: 31, seat: 9 })).toMatchObject({ seat: null });
    expect(readMove({ area: 'park', petId: 'p1', x: 3, y: 3, seat: 2 })).toMatchObject({ seat: null });
    expect(readMove({ area: 'Not An Area!', petId: 'p1', x: 1, y: 1 })).toBeNull();
    expect(readMove({ area: 'park', petId: 'p1', x: Number.NaN, y: 1 })).toBeNull();
    expect(readMove({ area: 'park', x: 1, y: 1 })).toBeNull();
    expect(readMove('hello')).toBeNull();
  });

  it('uses world pixels on the world map, with rides and Ferris seats like the street', () => {
    expect(readMove({ area: 'world', petId: 'p1', x: 6144.25, y: 3950, facing: 1, moving: true, rideId: 'acorn-scooter', alt: 1.4 })).toMatchObject({
      x: 6144.25,
      y: 3950,
      rideId: 'acorn-scooter',
      alt: 1.4,
    });
    expect(readMove({ area: 'world', petId: 'p1', x: 99999, y: -3, seat: 2 })).toMatchObject({ x: 12288, y: 0, seat: 2, rideId: null });
  });

  it('keeps the tab that moved last, so closing an old tab does not hide you', () => {
    const p = new TownPresence();
    const pet = { speciesId: 'cat', colorId: 'ginger', outfit: {} };
    const me = { id: 'u1', displayName: 'Amy' };
    const at = (area: string, x: number) => ({ area, petId: 'p', x, y: 1, facing: 1 as const, moving: false, rideId: null, alt: 0, seat: null });
    p.move('tab1', me, pet, at('park', 1));
    p.move('tab2', me, pet, at('arcade', 2));
    expect(p.list('park')).toEqual([]);
    expect(p.list('arcade')).toHaveLength(1);
    expect(p.leave('tab1', 'u1')).toBeNull();
    expect(p.leave('tab2', 'u1')).toBe('arcade');
    expect(p.list('arcade')).toEqual([]);
  });
});

describe('walking around town over sockets', () => {
  let http: HttpServer | undefined;
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.disconnect();
    await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()));
    http = undefined;
  });

  it('shows players in the same area, with their real pet and ride, and when they leave', async () => {
    http = createServer(createApp({ authRateLimit: false }));
    attachChat(http);
    await new Promise<void>((resolve) => http!.listen(0, resolve));
    const url = `http://localhost:${(http.address() as AddressInfo).port}`;

    const open = async (token: string) => {
      const s = connect(url, { transports: ['websocket'], extraHeaders: { cookie: `kk_sid=${token}` }, reconnection: false, forceNew: true });
      sockets.push(s);
      const seen: TownWalkerDTO[] = [];
      const gone: string[] = [];
      const snapshots: { area: string; ids: string[] }[] = [];
      s.on('town:walkers', (area: string, w: TownWalkerDTO[]) => snapshots.push({ area, ids: w.map((x) => x.userId) }));
      s.on('town:walker', (w: TownWalkerDTO) => seen.push(w));
      s.on('town:gone', (id: string) => gone.push(id));
      await new Promise((resolve) => s.once('chat:welcome', resolve));
      return { s, seen, gone, snapshots };
    };

    const { species, colors, vehicles } = getGameData();
    const amy = await createPlayer('townamy');
    const ben = await createPlayer('townben');
    const amysPet = await adoptPet(amy.id, { name: 'Pip', speciesId: species[0]!.id, colorId: species[0]!.colorIds?.[0] ?? colors[0]!.id });
    const bensPet = await adoptPet(ben.id, { name: 'Bo', speciesId: species[1]!.id, colorId: species[1]!.colorIds?.[0] ?? colors[0]!.id });
    const ride = vehicles.find((v) => v.price > 0)!.id;
    await prisma.userVehicle.create({ data: { userId: amy.id, vehicleId: ride } });

    const a = await open(amy.token);
    const b = await open(ben.token);
    b.s.emit('town:move', { area: 'street', petId: bensPet.id, x: 5, y: 4.5, facing: 1, moving: false });
    await expect.poll(() => b.snapshots.length).toBe(1);

    // Someone else's pet can't be used to walk around as them.
    a.s.emit('town:move', { area: 'street', petId: bensPet.id, x: 1, y: 4.5, facing: 1, moving: true });
    await sleep(150);
    expect(b.seen).toEqual([]);

    // Driving her own ride down the street: Ben sees it. A ride she doesn't own is dropped.
    a.s.emit('town:move', { area: 'street', petId: amysPet.id, x: 9, y: 5.5, facing: -1, moving: true, rideId: ride, alt: 0 });
    await expect.poll(() => b.seen.length).toBe(1);
    expect(b.seen[0]).toMatchObject({ userId: amy.id, area: 'street', x: 9, y: 5.5, facing: -1, rideId: ride, pet: { speciesId: amysPet.speciesId } });
    await sleep(60);
    a.s.emit('town:move', { area: 'street', petId: amysPet.id, x: 9.5, y: 5.5, facing: -1, moving: true, rideId: 'not_mine', alt: 0 });
    await expect.poll(() => b.seen.length).toBe(2);
    expect(b.seen[1]!.rideId).toBeNull();
    expect(a.seen).toEqual([]);

    // Amy goes into the Arcade: Ben (on the street) stops seeing her and doesn't hear her moves there.
    await sleep(60);
    a.s.emit('town:move', { area: 'arcade', petId: amysPet.id, x: 2, y: 1, facing: 1, moving: false });
    await expect.poll(() => b.gone).toEqual([amy.id]);
    await sleep(100);
    expect(b.seen).toHaveLength(2);

    // Ben follows her in and sees her there.
    await sleep(60);
    b.s.emit('town:move', { area: 'arcade', petId: bensPet.id, x: 3, y: 1, facing: 1, moving: false });
    await expect.poll(() => b.snapshots.at(-1)).toEqual({ area: 'arcade', ids: [amy.id] });

    // Amy goes home: gone for Ben.
    a.s.emit('town:leave');
    await expect.poll(() => b.gone).toEqual([amy.id, amy.id]);
  });
});
