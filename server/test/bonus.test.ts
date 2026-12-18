import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { clock, DAY_MS } from '../src/lib/clock.ts';
import { claimBonuses, dayBefore, isBirthday, setBirthday, streakAmount } from '../src/services/bonus.ts';
import { createPlayer, getCoins, ledgerTotal } from './helpers.ts';

/** Noon in the game's timezone (America/Chicago is UTC-6 in winter), so day boundaries are clear. */
const noon = (iso: string) => new Date(`${iso}T18:00:00Z`);

afterEach(() => clock.reset());

describe('daily login bonus', () => {
  it('finds the day before, across months, years and leap days', () => {
    expect(dayBefore('2026-03-01')).toBe('2026-02-28');
    expect(dayBefore('2028-03-01')).toBe('2028-02-29');
    expect(dayBefore('2027-01-01')).toBe('2026-12-31');
  });

  it('repeats the streak list after its last day', () => {
    const amounts = [10, 20, 30];
    expect([1, 2, 3, 4, 7].map((n) => streakAmount(n, amounts))).toEqual([10, 20, 30, 10, 10]);
  });

  it('pays once a day, grows with a streak, and resets after a missed day', async () => {
    const { streak } = getGameData().config.loginBonus;
    const p = await createPlayer();
    const start = await getCoins(p.id);
    clock.setNow(noon('2026-12-10'));

    const first = await claimBonuses(p.id);
    expect(first.daily).toEqual({ amount: streak[0], streak: 1 });
    expect(first.tomorrow).toBe(streak[1]);
    expect((await claimBonuses(p.id)).daily).toBeNull();

    clock.setNow(noon('2026-12-11'));
    expect((await claimBonuses(p.id)).daily).toEqual({ amount: streak[1], streak: 2 });

    clock.setNow(noon('2026-12-13')); // skipped the 12th
    expect((await claimBonuses(p.id)).daily).toEqual({ amount: streak[0], streak: 1 });

    expect(await getCoins(p.id)).toBe(start + streak[0]! * 2 + streak[1]!);
    expect(await ledgerTotal(p.id)).toBe(await getCoins(p.id));
  });

  it('only pays once when two tabs claim at the same moment', async () => {
    const p = await createPlayer();
    const start = await getCoins(p.id);
    const results = await Promise.allSettled([claimBonuses(p.id), claimBonuses(p.id), claimBonuses(p.id)]);
    const paid = results.filter((r) => r.status === 'fulfilled' && r.value.daily).length;
    expect(paid).toBe(1);
    expect(await getCoins(p.id)).toBe(start + streakAmount(1));
  });
});

describe('birthday bonus', () => {
  it('treats Feb 29 birthdays as Feb 28 in other years', () => {
    const leapling = { month: 2, day: 29 };
    expect(isBirthday('2027-02-28', leapling)).toBe(true);
    expect(isBirthday('2028-02-28', leapling)).toBe(false);
    expect(isBirthday('2028-02-29', leapling)).toBe(true);
  });

  it('pays on the birthday, once a year', async () => {
    const { birthdayCoins } = getGameData().config.loginBonus;
    const p = await createPlayer();
    await setBirthday(p.id, { month: 12, day: 20 });

    clock.setNow(noon('2026-12-19'));
    expect((await claimBonuses(p.id)).birthday).toBeNull();

    clock.setNow(noon('2026-12-20'));
    const before = await getCoins(p.id);
    const res = await claimBonuses(p.id);
    expect(res.birthday).toEqual({ amount: birthdayCoins });
    expect(await getCoins(p.id)).toBe(before + birthdayCoins + res.daily!.amount);

    clock.advance(1000);
    expect((await claimBonuses(p.id)).birthday).toBeNull();

    clock.setNow(new Date(noon('2026-12-20').getTime() + 365 * DAY_MS));
    expect((await claimBonuses(p.id)).birthday).toEqual({ amount: birthdayCoins });
    expect(await ledgerTotal(p.id)).toBe(await getCoins(p.id));
  });

  it('can only be set once, and must be a real date', async () => {
    const app = createApp();
    const p = await createPlayer();
    const post = (body: object) => request(app).post('/api/birthday').set('Cookie', `${SESSION_COOKIE}=${p.token}`).send(body);

    expect((await post({ month: 2, day: 30 })).status).toBe(400);
    const ok = await post({ month: 7, day: 4 });
    expect(ok.status).toBe(200);
    expect(ok.body.user.birthday).toEqual({ month: 7, day: 4 });
    expect((await post({ month: 12, day: 18 })).status).toBe(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: p.id } })).birthMonth).toBe(7);
  });

  it('is saved from the sign-up form', async () => {
    const app = createApp();
    const { createInviteCode } = await import('../src/auth/invites.ts');
    const invite = await createInviteCode(prisma, { maxUses: 1 });
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'bdaykid', password: 'password123', inviteCode: invite.code, birthday: { month: 3, day: 14 } });
    expect(res.status).toBe(201);
    expect(res.body.user.birthday).toEqual({ month: 3, day: 14 });
  });
});
