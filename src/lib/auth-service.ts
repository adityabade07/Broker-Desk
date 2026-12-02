import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { hashPassword, verifyPassword, passwordSchema, isLocked, LOCK_AFTER, LOCK_MINUTES } from "./password";
import { assertCan, type Actor, type Role } from "./policy";

export interface UserRec { id: string; name: string; email: string; passwordHash: string; role: Role; isActive: boolean; failedLogins: number; lockedUntil: Date | null }
export interface Store {
  userByEmail(email: string): Promise<UserRec | null>;
  userById(id: string): Promise<UserRec | null>;
  insertUser(u: Omit<UserRec, "id">): Promise<UserRec>;
  updateUser(id: string, patch: Partial<Omit<UserRec, "id">>): Promise<void>;
  countActiveSuperAdmins(): Promise<number>;
  insertSession(s: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void>;
  sessionByHash(h: string): Promise<{ userId: string; expiresAt: Date } | null>;
  deleteSession(h: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  insertReset(r: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void>;
  resetByHash(h: string): Promise<{ userId: string; expiresAt: Date; usedAt: Date | null } | null>;
  markResetUsed(h: string, at: Date): Promise<void>;
  log(e: { userId: string | null; action: string; entity: string; entityId: string; ip?: string }): Promise<void>;
}
export type AuthCode = "INVALID_CREDENTIALS" | "LOCKED" | "INVALID_TOKEN" | "EMAIL_TAKEN" | "LAST_SUPER_ADMIN" | "NOT_FOUND" | "WRONG_CURRENT_PASSWORD";
export class AuthError extends Error { constructor(public code: AuthCode) { super(code); } }

const SESSION_DAYS = 7, RESET_MINUTES = 60;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const addMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
const toActor = (u: UserRec): Actor => ({ id: u.id, role: u.role, isActive: u.isActive });
let dummyHash: Promise<string> | undefined;

/** Same error for unknown email and wrong password; a dummy verify keeps timing similar. */
export async function login(s: Store, email: string, password: string, ip?: string, now = new Date()) {
  const u = await s.userByEmail(email.trim().toLowerCase());
  if (!u || !u.isActive) {
    await verifyPassword(await (dummyHash ??= hashPassword("not-a-real-password")), password);
    await s.log({ userId: null, action: "login.failed", entity: "User", entityId: "unknown", ip });
    throw new AuthError("INVALID_CREDENTIALS");
  }
  if (isLocked(u.lockedUntil, now)) { await s.log({ userId: u.id, action: "login.locked", entity: "User", entityId: u.id, ip }); throw new AuthError("LOCKED"); }
  if (!(await verifyPassword(u.passwordHash, password))) {
    const fails = u.failedLogins + 1;
    await s.updateUser(u.id, fails >= LOCK_AFTER ? { failedLogins: 0, lockedUntil: addMs(now, LOCK_MINUTES * 60_000) } : { failedLogins: fails });
    await s.log({ userId: u.id, action: "login.failed", entity: "User", entityId: u.id, ip });
    throw new AuthError("INVALID_CREDENTIALS");
  }
  await s.updateUser(u.id, { failedLogins: 0, lockedUntil: null });
  const token = newToken();
  await s.insertSession({ tokenHash: sha(token), userId: u.id, expiresAt: addMs(now, SESSION_DAYS * 86_400_000) });
  await s.log({ userId: u.id, action: "login.ok", entity: "User", entityId: u.id, ip });
  return { token, actor: toActor(u) };
}
export async function getSession(s: Store, token: string, now = new Date()): Promise<Actor | null> {
  const sess = await s.sessionByHash(sha(token));
  if (!sess || sess.expiresAt <= now) return null;
  const u = await s.userById(sess.userId);
  return u && u.isActive ? toActor(u) : null;
}
export const logout = (s: Store, token: string) => s.deleteSession(sha(token));

/** Returns a token to email, or null if no such user. Callers must show the same message either way. */
export async function requestPasswordReset(s: Store, email: string, now = new Date()): Promise<string | null> {
  const u = await s.userByEmail(email.trim().toLowerCase());
  if (!u || !u.isActive) return null;
  const token = newToken();
  await s.insertReset({ tokenHash: sha(token), userId: u.id, expiresAt: addMs(now, RESET_MINUTES * 60_000) });
  await s.log({ userId: u.id, action: "password.reset_requested", entity: "User", entityId: u.id });
  return token;
}
export async function resetPassword(s: Store, token: string, newPassword: string, now = new Date()) {
  const pw = passwordSchema.parse(newPassword);
  const r = await s.resetByHash(sha(token));
  if (!r || r.usedAt || r.expiresAt <= now) throw new AuthError("INVALID_TOKEN");
  await s.updateUser(r.userId, { passwordHash: await hashPassword(pw), failedLogins: 0, lockedUntil: null });
  await s.markResetUsed(sha(token), now);
  await s.deleteUserSessions(r.userId); // sign out everywhere
  await s.log({ userId: r.userId, action: "password.reset_done", entity: "User", entityId: r.userId });
}

const newUserSchema = z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email(),
  password: passwordSchema, role: z.enum(["SUPER_ADMIN", "BROKER", "EMPLOYEE"]) });
export async function createUser(s: Store, actor: Actor | null, input: unknown) {
  assertCan(actor, "user:manage");
  const d = newUserSchema.parse(input);
  if (await s.userByEmail(d.email)) throw new AuthError("EMAIL_TAKEN");
  const u = await s.insertUser({ name: d.name, email: d.email, passwordHash: await hashPassword(d.password), role: d.role, isActive: true, failedLogins: 0, lockedUntil: null });
  await s.log({ userId: actor.id, action: "user.created", entity: "User", entityId: u.id });
  return { id: u.id, email: u.email, role: u.role };
}
/** Change role or active flag; the last active Super Admin can never be demoted or deactivated. */
export async function updateUserAccess(s: Store, actor: Actor | null, userId: string, patch: { role?: Role; isActive?: boolean }) {
  assertCan(actor, "user:manage");
  const u = await s.userById(userId);
  if (!u) throw new AuthError("NOT_FOUND");
  const losesAdmin = u.role === "SUPER_ADMIN" && u.isActive && (patch.role && patch.role !== "SUPER_ADMIN" || patch.isActive === false);
  if (losesAdmin && (await s.countActiveSuperAdmins()) <= 1) throw new AuthError("LAST_SUPER_ADMIN");
  await s.updateUser(userId, patch);
  if (patch.isActive === false || patch.role) await s.deleteUserSessions(userId);
  await s.log({ userId: actor.id, action: "user.access_changed", entity: "User", entityId: userId });
}

/** Signed-in password change. Needs the current password (a stolen session alone can't take over the account); wrong guesses count toward the same lockout as login. */
export async function changePassword(s: Store, actor: Actor | null, current: string, next: string, now = new Date()) {
  if (!actor) throw new AuthError("INVALID_CREDENTIALS");
  const u = await s.userById(actor.id); if (!u || !u.isActive) throw new AuthError("INVALID_CREDENTIALS");
  if (isLocked(u.lockedUntil, now)) throw new AuthError("LOCKED");
  if (!(await verifyPassword(u.passwordHash, current))) {
    const fails = u.failedLogins + 1; await s.updateUser(u.id, fails >= LOCK_AFTER ? { failedLogins: 0, lockedUntil: addMs(now, LOCK_MINUTES * 60_000) } : { failedLogins: fails });
    await s.log({ userId: u.id, action: "password.change_failed", entity: "User", entityId: u.id }); throw new AuthError("WRONG_CURRENT_PASSWORD");
  }
  const pw = passwordSchema.parse(next);
  await s.updateUser(u.id, { passwordHash: await hashPassword(pw), failedLogins: 0, lockedUntil: null }); await s.deleteUserSessions(u.id); // sign out everywhere
  await s.log({ userId: u.id, action: "password.changed", entity: "User", entityId: u.id });
}
