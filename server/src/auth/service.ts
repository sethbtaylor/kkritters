import bcrypt from 'bcryptjs';
import type { LoginRequest, RegisterRequest, UserDTO } from '@kk/shared';
import { Prisma, prisma, type User } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock } from '../lib/clock.ts';
import { AppError, badRequest, conflict } from '../lib/errors.ts';
import { addItem } from '../services/inventory.ts';
import { credit } from '../services/wallet.ts';
import { normalizeInviteCode } from './invites.ts';
import { createSession } from './sessions.ts';

const bcryptRounds = () => Number(process.env.BCRYPT_ROUNDS ?? 10);

// Compared against when the username doesn't exist, so both failure paths take similar time.
let dummyHash: string | undefined;

export function toUserDTO(user: User): UserDTO {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    coins: user.coins,
    isAdmin: user.isAdmin,
  };
}

const usernameTaken = () => conflict('That username is already taken.', 'username_taken');

/**
 * One transaction: spend an invite use, create the account, grant starting coins and the
 * starter kit, and open a session. If any step fails, nothing is saved.
 */
export async function registerUser(input: RegisterRequest) {
  const { config } = getGameData();
  const username = input.username.toLowerCase();
  const code = normalizeInviteCode(input.inviteCode);
  const passwordHash = await bcrypt.hash(input.password, bcryptRounds());

  try {
    return await prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { username } })) throw usernameTaken();

      const now = clock.now();
      const invite = await tx.inviteCode.findUnique({ where: { code } });
      const invalidInvite = () => badRequest("That invite code isn't valid (or it's used up).", 'invalid_invite');
      if (!invite || invite.uses >= invite.maxUses || (invite.expiresAt && invite.expiresAt <= now)) {
        throw invalidInvite();
      }
      const { count } = await tx.inviteCode.updateMany({
        where: { code, uses: invite.uses },
        data: { uses: { increment: 1 } },
      });
      if (count === 0) throw invalidInvite();

      const isFirstUser = (await tx.user.count()) === 0;
      const user = await tx.user.create({
        data: { username, displayName: input.username, passwordHash, isAdmin: isFirstUser },
      });
      let coins = user.coins;
      if (config.startingCoins > 0) {
        coins = await credit(tx, user.id, config.startingCoins, 'signup:bonus');
      }
      for (const { itemId, quantity } of config.starterKit) {
        await addItem(tx, user.id, itemId, quantity);
      }
      const session = await createSession(tx, user.id);
      return { user: { ...user, coins }, ...session };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw usernameTaken();
    throw err;
  }
}

export async function loginUser(input: LoginRequest) {
  const user = await prisma.user.findUnique({ where: { username: input.username.toLowerCase() } });
  dummyHash ??= await bcrypt.hash('not-a-real-password', bcryptRounds());
  const ok = await bcrypt.compare(input.password, user?.passwordHash ?? dummyHash);
  if (!user || !ok) throw new AppError(401, 'bad_credentials', 'Wrong username or password.');
  const session = await createSession(prisma, user.id);
  return { user, ...session };
}
