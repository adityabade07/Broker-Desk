import { describe, it, expect, beforeEach } from "vitest";
import * as A from "../src/lib/auth-service";
import { hashPassword } from "../src/lib/password";
import type { Store, UserRec } from "../src/lib/auth-service";

function memStore() {
  const users = new Map<string, UserRec>(); const sessions = new Map<string, any>(); const resets = new Map<string, any>(); const logs: any[] = [];
  let n = 0;
  const s: Store = {
    userByEmail: async e => [...users.values()].find(u => u.email === e) ?? null,
    userById: async id => users.get(id) ?? null,
    insertUser: async u => { const r = { ...u, id: `u${++n}` }; users.set(r.id, r); return r; },
    updateUser: async (id, p) => { users.set(id, { ...users.get(id)!, ...p }); },
    countActiveSuperAdmins: async () => [...users.values()].filter(u => u.role === "SUPER_ADMIN" && u.isActive).length,
    insertSession: async x => { sessions.set(x.tokenHash, x); },
    sessionByHash: async h => sessions.get(h) ?? null,
    deleteSession: async h => { sessions.delete(h); },
    deleteUserSessions: async id => { for (const [k, v] of sessions) if (v.userId === id) sessions.delete(k); },
    insertReset: async r => { resets.set(r.tokenHash, { ...r, usedAt: null }); },
    resetByHash: async h => resets.get(h) ?? null,
    markResetUsed: async (h, at) => { resets.get(h).usedAt = at; },
    log: async e => { logs.push(e); },
  };
  return { s, users, sessions, logs };
}
const PW = "Str0ngPassw0rd";
let m: ReturnType<typeof memStore>; let admin: UserRec;
beforeEach(async () => {
  m = memStore();
  admin = await m.s.insertUser({ name: "Asha", email: "asha@x.in", passwordHash: await hashPassword(PW), role: "SUPER_ADMIN", isActive: true, failedLogins: 0, lockedUntil: null });
});
const code = async (p: Promise<unknown>) => p.then(() => "ok", e => e.code ?? e.name);

describe("login", () => {
  it("succeeds, creates a session, and logs it", async () => {
    const r = await A.login(m.s, " ASHA@x.in ", PW, "1.2.3.4");
    expect(r.actor.role).toBe("SUPER_ADMIN");
    expect(await A.getSession(m.s, r.token)).toMatchObject({ id: admin.id });
    expect(m.logs.at(-1).action).toBe("login.ok");
    expect([...m.sessions.keys()]).not.toContain(r.token); // only the hash is stored
  });
  it("gives the same error for unknown email and wrong password", async () => {
    expect(await code(A.login(m.s, "nobody@x.in", PW))).toBe("INVALID_CREDENTIALS");
    expect(await code(A.login(m.s, "asha@x.in", "wrong"))).toBe("INVALID_CREDENTIALS");
  });
  it("locks after 5 failures, even for the right password, then unlocks", async () => {
    const t = new Date("2026-12-01T10:00:00Z");
    for (let i = 0; i < 5; i++) await code(A.login(m.s, "asha@x.in", "bad", undefined, t));
    expect(await code(A.login(m.s, "asha@x.in", PW, undefined, new Date(t.getTime() + 60_000)))).toBe("LOCKED");
    expect(await code(A.login(m.s, "asha@x.in", PW, undefined, new Date(t.getTime() + 16 * 60_000)))).toBe("ok");
  });
  it("refuses inactive users", async () => {
    await m.s.updateUser(admin.id, { isActive: false });
    expect(await code(A.login(m.s, "asha@x.in", PW))).toBe("INVALID_CREDENTIALS");
  });
});
describe("sessions", () => {
  it("expire after 7 days and end on logout", async () => {
    const t = new Date("2026-12-01T10:00:00Z");
    const { token } = await A.login(m.s, "asha@x.in", PW, undefined, t);
    expect(await A.getSession(m.s, token, new Date(t.getTime() + 6 * 86_400_000))).not.toBeNull();
    expect(await A.getSession(m.s, token, new Date(t.getTime() + 8 * 86_400_000))).toBeNull();
    await A.logout(m.s, token);
    expect(await A.getSession(m.s, token, t)).toBeNull();
  });
  it("stop working when the user is deactivated", async () => {
    const b = await A.createUser(m.s, { id: admin.id, role: "SUPER_ADMIN", isActive: true }, { name: "Ravi", email: "ravi@x.in", password: PW, role: "BROKER" });
    const { token } = await A.login(m.s, "ravi@x.in", PW);
    await A.updateUserAccess(m.s, { id: admin.id, role: "SUPER_ADMIN", isActive: true }, b.id, { isActive: false });
    expect(await A.getSession(m.s, token)).toBeNull();
  });
});
describe("password reset", () => {
  it("returns null for unknown emails", async () => expect(await A.requestPasswordReset(m.s, "no@x.in")).toBeNull());
  it("works once, signs out other sessions, and rejects reuse", async () => {
    const { token: sess } = await A.login(m.s, "asha@x.in", PW);
    const tok = (await A.requestPasswordReset(m.s, "asha@x.in"))!;
    await A.resetPassword(m.s, tok, "NewStr0ngPass1");
    expect(await A.getSession(m.s, sess)).toBeNull();
    expect((await A.login(m.s, "asha@x.in", "NewStr0ngPass1")).actor.id).toBe(admin.id);
    expect(await code(A.resetPassword(m.s, tok, "Another0Pass99"))).toBe("INVALID_TOKEN");
  });
  it("rejects expired tokens and weak passwords", async () => {
    const t = new Date("2026-12-01T10:00:00Z");
    const tok = (await A.requestPasswordReset(m.s, "asha@x.in", t))!;
    expect(await code(A.resetPassword(m.s, tok, "NewStr0ngPass1", new Date(t.getTime() + 61 * 60_000)))).toBe("INVALID_TOKEN");
    expect(await code(A.resetPassword(m.s, tok, "weak", t))).toBe("ZodError");
  });
});
describe("user management", () => {
  const sa = () => ({ id: admin.id, role: "SUPER_ADMIN" as const, isActive: true });
  it("only Super Admin can create users", async () => {
    const input = { name: "Ravi", email: "ravi@x.in", password: PW, role: "EMPLOYEE" };
    expect(await code(A.createUser(m.s, { id: "x", role: "BROKER", isActive: true }, input))).toBe("Error");
    expect(await code(A.createUser(m.s, null, input))).toBe("Error");
    expect(await code(A.createUser(m.s, sa(), input))).toBe("ok");
  });
  it("rejects duplicate emails and invalid input", async () => {
    expect(await code(A.createUser(m.s, sa(), { name: "A", email: "asha@x.in", password: PW, role: "BROKER" }))).toBe("ZodError");
    expect(await code(A.createUser(m.s, sa(), { name: "Asha 2", email: "ASHA@x.in", password: PW, role: "BROKER" }))).toBe("EMAIL_TAKEN");
  });
  it("never demotes or deactivates the last Super Admin", async () => {
    expect(await code(A.updateUserAccess(m.s, sa(), admin.id, { role: "BROKER" }))).toBe("LAST_SUPER_ADMIN");
    expect(await code(A.updateUserAccess(m.s, sa(), admin.id, { isActive: false }))).toBe("LAST_SUPER_ADMIN");
    await A.createUser(m.s, sa(), { name: "Second", email: "s2@x.in", password: PW, role: "SUPER_ADMIN" });
    expect(await code(A.updateUserAccess(m.s, sa(), admin.id, { role: "BROKER" }))).toBe("ok");
  });
});

describe("change password", () => {
  const sa = () => ({ id: admin.id, role: "SUPER_ADMIN" as const, isActive: true });
  it("changes the password, signs out every session, and logs it", async () => {
    const { token } = await A.login(m.s, "asha@x.in", PW); await A.changePassword(m.s, sa(), PW, "NewStr0ngPass1");
    expect(await A.getSession(m.s, token)).toBeNull(); expect(await code(A.login(m.s, "asha@x.in", PW))).toBe("INVALID_CREDENTIALS"); expect(await code(A.login(m.s, "asha@x.in", "NewStr0ngPass1"))).toBe("ok");
    expect(m.logs.some((l: any) => l.action === "password.changed")).toBe(true);
  });
  it("needs the right current password and a strong new one", async () => {
    expect(await code(A.changePassword(m.s, sa(), "wrong", "NewStr0ngPass1"))).toBe("WRONG_CURRENT_PASSWORD");
    expect(await code(A.changePassword(m.s, sa(), PW, "weak"))).toBe("ZodError"); expect(await code(A.changePassword(m.s, null, PW, "NewStr0ngPass1"))).toBe("INVALID_CREDENTIALS");
  });
  it("locks the account after repeated wrong current passwords", async () => {
    const t = new Date("2026-12-01T10:00:00Z"); for (let i = 0; i < 5; i++) await code(A.changePassword(m.s, sa(), "wrong", "NewStr0ngPass1", t));
    expect(await code(A.changePassword(m.s, sa(), PW, "NewStr0ngPass1", new Date(t.getTime() + 60_000)))).toBe("LOCKED");
  });
});
