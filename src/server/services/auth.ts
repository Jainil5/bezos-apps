import { getDb, type Db } from "@/server/db/connection";
import { newId, newSecureToken, sha256Hex } from "@/server/db/ids";
import { nowIso } from "@/lib/date";
import { hashPassword, verifyPassword } from "./password";
import {
  countUsers,
  createUser,
  findUserByEmail,
  findUserById,
  listOrganizationsForUser,
  type OrganizationRow,
  type UserRow,
} from "@/server/repositories/shared";

export const SESSION_COOKIE_NAME = "bezos_session";
const SESSION_TTL_DAYS = 30;

export interface SessionContext {
  user: Omit<UserRow, "password_hash">;
  organization: OrganizationRow | null;
}

export interface AuthService {
  registerFirstUser(input: {
    email: string;
    password: string;
    displayName: string;
  }): Omit<UserRow, "password_hash">;
  signIn(input: { email: string; password: string }): {
    token: string;
    expiresAt: string;
    user: Omit<UserRow, "password_hash">;
  };
  resolveSession(token: string): SessionContext | null;
  signOut(token: string): void;
  isFirstRun(): boolean;
}

function publicUser(user: UserRow): Omit<UserRow, "password_hash"> {
  const { password_hash: _ignored, ...rest } = user;
  void _ignored;
  return rest;
}

function createSessionRow(userId: string, db: Db): { token: string; expiresAt: string } {
  const token = newSecureToken(32);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, organization_id, expires_at, created_at)
     VALUES (?, ?, ?, NULL, ?, ?)`,
  ).run(newId("ses"), sha256Hex(token), userId, expiresAt, nowIso());
  return { token, expiresAt };
}

/**
 * Local authentication. Deliberately small: it exists so the local
 * installation has a real sign-in, not because it is a production identity
 * system. Replace `AuthService` with a hosted provider before exposing the app.
 */
export const localAuthService: AuthService = {
  isFirstRun(db: Db = getDb()): boolean {
    return countUsers(db) === 0;
  },

  registerFirstUser(input, db: Db = getDb()) {
    if (countUsers(db) > 0) {
      throw new Error("A local account already exists. Sign in instead.");
    }
    const email = input.email.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Enter a valid email address");
    const user = createUser(
      {
        email,
        passwordHash: hashPassword(input.password),
        displayName: input.displayName.trim() || email,
      },
      db,
    );
    return publicUser(user);
  },

  signIn(input, db: Db = getDb()) {
    const user = findUserByEmail(input.email, db);
    if (!user || !verifyPassword(input.password, user.password_hash)) {
      throw new Error("Invalid email or password");
    }
    const session = createSessionRow(user.id, db);
    return { ...session, user: publicUser(user) };
  },

  resolveSession(token, db: Db = getDb()): SessionContext | null {
    if (!token) return null;
    const row = db
      .prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?")
      .get(sha256Hex(token)) as { user_id: string; expires_at: string } | undefined;
    if (!row) return null;
    if (row.expires_at < nowIso()) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
      return null;
    }
    const user = findUserById(row.user_id, db);
    if (!user) return null;
    const organizations = listOrganizationsForUser(user.id, db);
    return { user: publicUser(user), organization: organizations[0] ?? null };
  },

  signOut(token, db: Db = getDb()): void {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
  },
};
