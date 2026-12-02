import type { Pool } from "pg";
import type { Store, UserRec } from "../lib/auth-service";
const toUser = (r: any): UserRec => ({ id: r.id, name: r.name, email: r.email, passwordHash: r.password_hash, role: r.role, isActive: r.is_active, failedLogins: r.failed_logins, lockedUntil: r.locked_until });
const COLS: Record<string, string> = { name: "name", email: "email", passwordHash: "password_hash", role: "role", isActive: "is_active", failedLogins: "failed_logins", lockedUntil: "locked_until" }; // whitelist: patch keys never reach SQL directly
export const pgStore = (db: Pool): Store => ({
  userByEmail: async e => { const r = await db.query("SELECT * FROM users WHERE lower(email) = lower($1)", [e]); return r.rows[0] ? toUser(r.rows[0]) : null; },
  userById: async id => { const r = await db.query("SELECT * FROM users WHERE id = $1", [id]); return r.rows[0] ? toUser(r.rows[0]) : null; },
  insertUser: async u => toUser((await db.query("INSERT INTO users (name,email,password_hash,role,is_active,failed_logins,locked_until) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    [u.name, u.email, u.passwordHash, u.role, u.isActive, u.failedLogins, u.lockedUntil])).rows[0]),
  updateUser: async (id, patch) => {
    const keys = Object.keys(patch).filter(k => k in COLS); if (!keys.length) return;
    await db.query(`UPDATE users SET ${keys.map((k, i) => `${COLS[k]} = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...keys.map(k => (patch as any)[k])]);
  },
  countActiveSuperAdmins: async () => Number((await db.query("SELECT count(*) FROM users WHERE role = 'SUPER_ADMIN' AND is_active")).rows[0].count),
  insertSession: async s => { await db.query("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)", [s.tokenHash, s.userId, s.expiresAt]); },
  sessionByHash: async h => { const r = (await db.query("SELECT user_id, expires_at FROM sessions WHERE token_hash = $1", [h])).rows[0]; return r ? { userId: r.user_id, expiresAt: r.expires_at } : null; },
  deleteSession: async h => { await db.query("DELETE FROM sessions WHERE token_hash = $1", [h]); },
  deleteUserSessions: async id => { await db.query("DELETE FROM sessions WHERE user_id = $1", [id]); },
  insertReset: async r => { await db.query("INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES ($1,$2,$3)", [r.tokenHash, r.userId, r.expiresAt]); },
  resetByHash: async h => { const r = (await db.query("SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = $1", [h])).rows[0]; return r ? { userId: r.user_id, expiresAt: r.expires_at, usedAt: r.used_at } : null; },
  markResetUsed: async (h, at) => { await db.query("UPDATE password_resets SET used_at = $2 WHERE token_hash = $1", [h, at]); },
  log: async e => { await db.query("INSERT INTO activity_logs (user_id,action,entity,entity_id,ip) VALUES ($1,$2,$3,$4,$5)", [e.userId, e.action, e.entity, e.entityId, e.ip ?? null]); },
});
