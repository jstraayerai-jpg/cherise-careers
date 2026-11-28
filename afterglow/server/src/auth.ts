import type { Ctx } from "./context.ts";
import { HttpError, hashPassword, newId, now, randomToken, sha256, verifyPassword } from "./util.ts";
import { createHousehold } from "./settings.ts";

export const SESSION_COOKIE = "afterglow_session";
const SESSION_DAYS = 60;

export interface Principal {
  kind: "session" | "token";
  householdId: string;
  userId: string | null;
  userName: string;
  /** `ingest` tokens can only add photographs — a leaked Shortcut token cannot read anything. */
  scope: "full" | "api" | "ingest";
  isDemo: boolean;
  homeHouseholdId: string | null;
  contributor: string | null;
  sessionId?: string;
}

export function hasOwner(ctx: Ctx): boolean {
  return !!ctx.db.prepare("SELECT 1 FROM users LIMIT 1").get();
}

export function setupOwner(ctx: Ctx, input: { email: string; name: string; password: string; householdName: string }): { userId: string; householdId: string } {
  if (hasOwner(ctx)) throw new HttpError(409, "This Afterglow already has an owner. Sign in instead.", "already_setup");
  if (input.password.length < 10) throw new HttpError(400, "Choose a passphrase of at least 10 characters.", "weak_password");
  const householdId = createHousehold(ctx, input.householdName || "Our family");
  const userId = newId("usr");
  ctx.db
    .prepare("INSERT INTO users (id, household_id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, 'owner', ?)")
    .run(userId, householdId, input.email.trim().toLowerCase(), input.name.trim() || "Parent", hashPassword(input.password), now());
  return { userId, householdId };
}

export function login(ctx: Ctx, email: string, password: string): { userId: string; householdId: string } {
  const row = ctx.db.prepare("SELECT id, household_id, password_hash FROM users WHERE email = ?").get(email.trim().toLowerCase()) as
    | { id: string; household_id: string; password_hash: string }
    | undefined;
  // Same work whether or not the account exists, so timing says nothing.
  const ok = verifyPassword(password, row?.password_hash ?? "scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "==");
  if (!row || !ok) throw new HttpError(401, "That email and passphrase don't match.", "invalid_login");
  return { userId: row.id, householdId: row.household_id };
}

export function createSession(ctx: Ctx, opts: { userId: string | null; householdId: string; homeHouseholdId?: string | null; userAgent?: string }): string {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
  ctx.db
    .prepare("INSERT INTO sessions (id, user_id, household_id, home_household_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(sha256(token), opts.userId, opts.householdId, opts.homeHouseholdId ?? null, now(), expires, opts.userAgent?.slice(0, 200) ?? null);
  return token;
}

export function destroySession(ctx: Ctx, token: string): void {
  ctx.db.prepare("DELETE FROM sessions WHERE id = ?").run(sha256(token));
}

export function switchSessionHousehold(ctx: Ctx, sessionId: string, householdId: string, homeHouseholdId: string | null): void {
  ctx.db.prepare("UPDATE sessions SET household_id = ?, home_household_id = ? WHERE id = ?").run(householdId, homeHouseholdId, sessionId);
}

export function principalFromSession(ctx: Ctx, token: string | undefined): Principal | null {
  if (!token) return null;
  const id = sha256(token);
  const row = ctx.db
    .prepare(
      `SELECT s.id, s.user_id, s.household_id, s.home_household_id, s.expires_at, u.name AS user_name, h.is_demo
       FROM sessions s JOIN households h ON h.id = s.household_id LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    )
    .get(id) as { id: string; user_id: string | null; household_id: string; home_household_id: string | null; expires_at: string; user_name: string | null; is_demo: number } | undefined;
  if (!row) return null;
  if (row.expires_at < now()) {
    ctx.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    return null;
  }
  return {
    kind: "session",
    householdId: row.household_id,
    userId: row.user_id,
    userName: row.user_name ?? "Guest",
    scope: "full",
    isDemo: !!row.is_demo,
    homeHouseholdId: row.home_household_id,
    contributor: row.user_name,
    sessionId: row.id,
  };
}

export function createApiToken(ctx: Ctx, householdId: string, name: string, kind: "ingest" | "api", contributor?: string | null): { id: string; token: string } {
  const token = `agl_${kind}_${randomToken(24)}`;
  const id = newId("tok");
  ctx.db
    .prepare("INSERT INTO api_tokens (id, household_id, name, kind, token_hash, hint, contributor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, householdId, name.trim() || "Token", kind, sha256(token), `${token.slice(0, 14)}…${token.slice(-4)}`, contributor?.trim() || null, now());
  return { id, token };
}

export function principalFromToken(ctx: Ctx, bearer: string | undefined): Principal | null {
  if (!bearer?.startsWith("agl_")) return null;
  const row = ctx.db
    .prepare(
      `SELECT t.id, t.household_id, t.kind, t.name, t.contributor, h.is_demo FROM api_tokens t JOIN households h ON h.id = t.household_id
       WHERE t.token_hash = ? AND t.revoked_at IS NULL`,
    )
    .get(sha256(bearer)) as { id: string; household_id: string; kind: "ingest" | "api"; name: string; contributor: string | null; is_demo: number } | undefined;
  if (!row) return null;
  ctx.db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").run(now(), row.id);
  return {
    kind: "token",
    householdId: row.household_id,
    userId: null,
    userName: row.name,
    scope: row.kind,
    isDemo: !!row.is_demo,
    homeHouseholdId: null,
    contributor: row.contributor ?? row.name,
  };
}

export function listApiTokens(ctx: Ctx, householdId: string) {
  return ctx.db
    .prepare("SELECT id, name, kind, hint, contributor, last_used_at AS lastUsedAt, created_at AS createdAt FROM api_tokens WHERE household_id = ? AND revoked_at IS NULL ORDER BY created_at DESC")
    .all(householdId);
}

export function revokeApiToken(ctx: Ctx, householdId: string, id: string): void {
  ctx.db.prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND household_id = ?").run(now(), id, householdId);
}
