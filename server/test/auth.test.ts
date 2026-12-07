import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createInviteCode } from '../src/auth/invites.ts';
import { loginUser, setPassword } from '../src/auth/service.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';

let app: ReturnType<typeof createApp>;
beforeEach(() => {
  app = createApp({ authRateLimit: false });
});

const signup = (body: object) => request(app).post('/api/auth/register').send(body);
const cookieFrom = (res: request.Response) => {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.[0]?.split(';')[0] ?? '';
};

describe('registration', () => {
  it('requires a valid invite code', async () => {
    expect((await signup({ username: 'sam', password: 'password123' })).status).toBe(400);
    const res = await signup({ username: 'sam', password: 'password123', inviteCode: 'NOPE-NOPE' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_invite');
  });

  it('creates the account with starting coins, the starter kit and an httpOnly session cookie', async () => {
    const { code } = await createInviteCode(prisma, { maxUses: 5 });
    const res = await signup({ username: 'Sam_01', password: 'password123', inviteCode: code.toLowerCase() });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ username: 'sam_01', displayName: 'Sam_01' });
    expect(res.body.user.coins).toBe(getGameData().config.startingCoins);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const inv = await request(app).get('/api/inventory').set('Cookie', cookieFrom(res));
    for (const kit of getGameData().config.starterKit) {
      expect(inv.body.items).toContainEqual({ itemId: kit.itemId, quantity: kit.quantity, inUse: 0 });
    }
  });

  it('stops working once an invite is used up', async () => {
    const { code } = await createInviteCode(prisma, { maxUses: 1 });
    expect((await signup({ username: 'first', password: 'password123', inviteCode: code })).status).toBe(201);
    const res = await signup({ username: 'second', password: 'password123', inviteCode: code });
    expect(res.body.error.code).toBe('invalid_invite');
  });

  it('treats usernames case-insensitively and does not burn an invite on a duplicate', async () => {
    const { code } = await createInviteCode(prisma, { maxUses: 2 });
    await signup({ username: 'Robin', password: 'password123', inviteCode: code });
    const res = await signup({ username: 'robin', password: 'password123', inviteCode: code });
    expect(res.status).toBe(409);
    expect((await prisma.inviteCode.findUniqueOrThrow({ where: { code } })).uses).toBe(1);
  });
});

describe('login and sessions', () => {
  async function registered() {
    const { code } = await createInviteCode(prisma, { maxUses: 1 });
    await signup({ username: 'kit', password: 'password123', inviteCode: code });
  }

  it('gives the same error for a wrong password and an unknown user', async () => {
    await registered();
    const wrongPass = await request(app).post('/api/auth/login').send({ username: 'kit', password: 'nope-nope' });
    const noUser = await request(app).post('/api/auth/login').send({ username: 'ghost', password: 'nope-nope' });
    expect(wrongPass.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPass.body.error.message).toBe(noUser.body.error.message);
  });

  it('logs in, reads /me, and logs out (which kills the session)', async () => {
    await registered();
    const login = await request(app).post('/api/auth/login').send({ username: 'KIT', password: 'password123' });
    expect(login.status).toBe(200);
    const cookie = cookieFrom(login);

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.body.user.username).toBe('kit');

    await request(app).post('/api/auth/logout').set('Cookie', cookie).send({});
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).body.user).toBeNull();
    expect((await request(app).get('/api/pets').set('Cookie', cookie)).status).toBe(401);
  });

  it('protects game endpoints and only accepts JSON for changes', async () => {
    expect((await request(app).get('/api/pets')).status).toBe(401);
    const form = await request(app).post('/api/auth/login').type('form').send('username=kit&password=x');
    expect(form.status).toBe(415);
  });
});

describe('password reset (admin command)', () => {
  it('sets a new password, retires the old one and signs the player out', async () => {
    const { code } = await createInviteCode(prisma, { maxUses: 1 });
    const res = await signup({ username: 'Forgetful', password: 'old-password-1', inviteCode: code });
    expect(res.status).toBe(201);
    const { user, signedOut } = await setPassword('forgetful', 'brand-new-pass');
    expect(user.displayName).toBe('Forgetful');
    expect(signedOut).toBe(1);
    await expect(loginUser({ username: 'forgetful', password: 'old-password-1' })).rejects.toMatchObject({ status: 401 });
    expect((await loginUser({ username: 'Forgetful', password: 'brand-new-pass' })).user.id).toBe(user.id);
  });

  it('refuses short passwords and unknown players', async () => {
    await expect(setPassword('nobody-here', 'long-enough-1')).rejects.toMatchObject({ status: 404 });
    const { code } = await createInviteCode(prisma, { maxUses: 1 });
    await signup({ username: 'shorty', password: 'password123', inviteCode: code });
    await expect(setPassword('shorty', 'short')).rejects.toMatchObject({ status: 400 });
  });
});
