import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Prisma, PrismaClient } from './generated/prisma/client.ts';
import { resolveDatabaseUrl } from './lib/paths.ts';

const adapter = new PrismaBetterSqlite3({ url: resolveDatabaseUrl(process.env.DATABASE_URL) });

export const prisma = new PrismaClient({ adapter });

/** A Prisma client usable inside `prisma.$transaction(async (tx) => ...)`. */
export type Tx = Prisma.TransactionClient;
/** Either the root client or a transaction client, for read helpers that work in both. */
export type Db = PrismaClient | Tx;

export { Prisma };
export type { Pet, PetActivity, PetEquipment, Room, User } from './generated/prisma/client.ts';
