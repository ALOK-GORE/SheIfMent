import { eq } from 'drizzle-orm';
import { db, isPostgresConfigured } from './index.ts';
import { users } from './schema.ts';
import {
  localCreateUser,
  localGetUserByEmail,
  localGetUserById,
  localGetUserByUsername,
  type StoredUser,
} from './localStore.ts';
import { hashPassword } from '../lib/auth-crypto.ts';

export async function getUserByEmail(email: string): Promise<StoredUser | null> {
  const normalized = email.trim().toLowerCase();
  if (!isPostgresConfigured) {
    return localGetUserByEmail(normalized);
  }
  const [found] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  return found ?? null;
}

export async function getUserByUsername(username: string): Promise<StoredUser | null> {
  const normalized = username.trim();
  if (!isPostgresConfigured) {
    return localGetUserByUsername(normalized);
  }
  const [found] = await db.select().from(users).where(eq(users.username, normalized)).limit(1);
  return found ?? null;
}

export async function getUserById(userId: number): Promise<StoredUser | null> {
  if (!isPostgresConfigured) {
    return localGetUserById(userId);
  }
  const [found] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return found ?? null;
}

export async function createUser(
  username: string,
  email: string,
  plainPassword: string
): Promise<StoredUser> {
  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();
  const hashedPassword = hashPassword(plainPassword);

  if (!isPostgresConfigured) {
    return localCreateUser(cleanUsername, cleanEmail, hashedPassword);
  }

  const [created] = await db
    .insert(users)
    .values({
      username: cleanUsername,
      email: cleanEmail,
      hashedPassword,
      isActive: true,
    })
    .returning();

  return created;
}
