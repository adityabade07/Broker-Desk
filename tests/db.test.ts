import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import pg from "pg";
import { migrate } from "../src/db/migrate";
import { pgStore } from "../src/db/pg-store";
import * as A from "../src/lib/auth-service";
import { hashPassword } from "../src/lib/password";
const url = process.env.TEST_DATABASE_URL;
const PW = "Str0ngPassw0rd";

describe.skipIf(!url)("PostgreSQL constraints and store", () => {
  let db: pg.Pool;
  beforeAll(async () => { db = new pg.Pool({ connectionString: url }); await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await migrate(db); });
  afterAll(() => db.end());
  beforeEach(async () => { await db.query("TRUNCATE users, areas, owners, tenants, notifications, activity_logs RESTART IDENTITY CASCADE; ALTER SEQUENCE property_seq RESTART"); });
  const id = async (sql: string, p: any[] = []) => (await db.query(sql + " RETURNING id", p)).rows[0].id as string;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: any) => e.code as string);
  const UNIQUE = "23505", FK = "23503", CHECK = "23514", AUDIT = "23000";
  async function hier() {
    const area = await id("INSERT INTO areas(name) VALUES('Pune')");
    const wagholi = await id("INSERT INTO sub_areas(area_id,name) VALUES($1,'Wagholi')", [area]);
    const bakori = await id("INSERT INTO sub_areas(area_id,name) VALUES($1,'Bakori Road')", [area]);
    const society = await id("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Green Valley','Survey 12, Wagholi','412207')", [wagholi]);
    const b1 = await id("INSERT INTO buildings(society_id,name) VALUES($1,'Building 1')", [society]), b2 = await id("INSERT INTO buildings(society_id,name) VALUES($1,'Building 2')", [society]);
    const wa = await id("INSERT INTO wings(building_id,name) VALUES($1,'A')", [b1]), wb = await id("INSERT INTO wings(building_id,name) VALUES($1,'B')", [b1]);
    return { area, wagholi, bakori, society, b1, b2, wa, wb };
  }
  type H = Awaited<ReturnType<typeof hier>>;
  const flat = (h: H, n = "302", o: { building?: string; wing?: string | null; society?: string } = {}) =>
    id("INSERT INTO properties(society_id,building_id,wing_id,flat_number,floor,bhk) VALUES($1,$2,$3,$4,3,'2BHK')", [o.society ?? h.society, o.building ?? h.b1, o.wing === undefined ? h.wa : o.wing, n]);
  const tenant = () => id("INSERT INTO tenants(full_name,mobile) VALUES('Rahul','+919876543210')");
  const tenancy = async (p: string, status = "ACTIVE", extra = "") => db.query(`INSERT INTO tenancies(property_id,tenant_id,status,monthly_rent${extra ? "," + extra.split("=")[0] : ""}) VALUES($1,$2,$3,25000${extra ? "," + extra.split("=")[1] : ""})`, [p, await tenant(), status]);
  const listing = (p: string, type: string, price = 25000, extra = "") => db.query(`INSERT INTO property_listings(property_id,type,price${extra ? "," + extra.split("=")[0] : ""}) VALUES($1,$2,$3${extra ? "," + extra.split("=")[1] : ""})`, [p, type, price]);

  it("is migrated once and stays migrated", async () => { expect(await migrate(db)).toEqual([]); });
  it("blocks duplicate flats (case-insensitive, also with no wing) but allows the same number in another wing", async () => {
    const h = await hier(); await flat(h, "g01");
    expect(await code(flat(h, "G01"))).toBe(UNIQUE); expect(await code(flat(h, "G01", { wing: h.wb }))).toBe("ok");
    await flat(h, "101", { wing: null }); expect(await code(flat(h, "101", { wing: null }))).toBe(UNIQUE);
  });
  it("keeps building, wing and society consistent", async () => {
    const h = await hier(), s2 = await id("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Palm Court','Bakori Road, Pune','412207')", [h.bakori]);
    expect(await code(flat(h, "401", { building: h.b2, wing: h.wa }))).toBe(FK); // wing A belongs to building 1
    expect(await code(flat(h, "402", { society: s2 }))).toBe(FK);                // building 1 belongs to Green Valley
  });
  it("rejects duplicate society names per sub-area and bad pincodes", async () => {
    const h = await hier(), mk = (sub: string, name: string, pin = "412207") => db.query("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,$2,'Some address',$3)", [sub, name, pin]);
    expect(await code(mk(h.wagholi, "GREEN VALLEY"))).toBe(UNIQUE); expect(await code(mk(h.bakori, "Green Valley"))).toBe("ok"); expect(await code(mk(h.bakori, "X Towers", "012345"))).toBe(CHECK);
  });
  it("refuses to delete anything that has history", async () => {
    const h = await hier(), p = await flat(h); await tenancy(p);
    expect(["23001", "23503"]).toContain(await code(db.query("DELETE FROM societies WHERE id=$1", [h.society])));
    expect(["23001", "23503"]).toContain(await code(db.query("DELETE FROM properties WHERE id=$1", [p])));
    expect(["23001", "23503"]).toContain(await code(db.query("DELETE FROM areas WHERE id=$1", [h.area])));
  });
  it("generates sequential property codes", async () => { const h = await hier(); await flat(h, "1"); await flat(h, "2"); expect((await db.query("SELECT code FROM properties ORDER BY code")).rows.map(r => r.code)).toEqual(["PR-000001", "PR-000002"]); });
  it("allows one open tenancy per flat and keeps ended ones as history", async () => {
    const h = await hier(), p = await flat(h);
    await tenancy(p); expect(await code(tenancy(p, "NOTICE_GIVEN"))).toBe(UNIQUE);
    await db.query("UPDATE tenancies SET status='ENDED', actual_move_out='2026-12-01' WHERE property_id=$1", [p]);
    expect(await code(tenancy(p))).toBe("ok"); expect((await db.query("SELECT count(*) FROM tenancies WHERE property_id=$1", [p])).rows[0].count).toBe("2");
  });
  it("validates tenancy dates and status", async () => {
    const h = await hier(), p = await flat(h);
    expect(await code(tenancy(p, "ENDED"))).toBe(CHECK);                                   // ended needs an actual move-out
    expect(await code(tenancy(p, "ACTIVE", "actual_move_out='2026-01-01'"))).toBe(CHECK);  // open tenancy cannot have one
    await db.query("TRUNCATE tenancies");
    expect(await code(db.query("INSERT INTO tenancies(property_id,tenant_id,monthly_rent,move_in_date,expected_move_out) VALUES($1,$2,1000,'2026-05-01','2026-04-01')", [p, await tenant()]))).toBe(CHECK);
    expect(await code(db.query("INSERT INTO tenancies(property_id,tenant_id,monthly_rent,expected_move_out) VALUES($1,$2,1000,'2026-12-15')", [p, await tenant()]))).toBe("ok"); // move-in unknown is allowed
  });
  it("lets rent and sale coexist but not two open listings of one type", async () => {
    const h = await hier(), p = await flat(h);
    await listing(p, "RENT"); expect(await code(listing(p, "SALE", 9500000))).toBe("ok"); expect(await code(listing(p, "RENT", 30000))).toBe(UNIQUE);
    await db.query("UPDATE property_listings SET status='CLOSED', closed_at=now() WHERE property_id=$1 AND type='RENT'", [p]);
    expect(await code(listing(p, "RENT", 30000))).toBe("ok");
  });
  it("validates listing values", async () => {
    const h = await hier(), p = await flat(h);
    expect(await code(listing(p, "RENT", 0))).toBe(CHECK); expect(await code(listing(p, "SALE", 100, "deposit=5"))).toBe(CHECK);
    expect(await code(db.query("INSERT INTO property_listings(property_id,type,price,status) VALUES($1,'RENT',1,'CLOSED')", [p]))).toBe(CHECK);
  });
  it("owners: unique Indian mobile, one primary per flat, sane shares", async () => {
    const h = await hier(), p = await flat(h), o1 = await id("INSERT INTO owners(full_name,mobile) VALUES('Amit','+919876501234')"), o2 = await id("INSERT INTO owners(full_name,mobile) VALUES('Neha','+919876501235')");
    expect(await code(db.query("INSERT INTO owners(full_name,mobile) VALUES('Dup','+919876501234')"))).toBe(UNIQUE); expect(await code(db.query("INSERT INTO owners(full_name,mobile) VALUES('Bad','12345')"))).toBe(CHECK);
    const link = (o: string, primary: boolean, share = 50) => db.query("INSERT INTO property_owners(property_id,owner_id,is_primary,share_percent) VALUES($1,$2,$3,$4)", [p, o, primary, share]);
    expect(await code(link(o1, true))).toBe("ok"); expect(await code(link(o2, true))).toBe(UNIQUE); expect(await code(link(o2, false))).toBe("ok");
    expect(await code(db.query("UPDATE property_owners SET share_percent=150 WHERE owner_id=$1", [o2]))).toBe(CHECK);
  });
  it("follow-ups must link to a property, owner or tenant", async () => {
    const u = await id("INSERT INTO users(name,email,password_hash) VALUES('A','a@x.in','h')"), h = await hier(), p = await flat(h);
    const mk = (pid: string | null) => db.query("INSERT INTO follow_ups(property_id,assignee_id,purpose,due_at) VALUES($1,$2,'PROPERTY_VISIT',now())", [pid, u]);
    expect(await code(mk(null))).toBe(CHECK); expect(await code(mk(p))).toBe("ok");
  });
  it("audit log is append-only", async () => {
    const aid = await id("INSERT INTO activity_logs(action,entity,entity_id) VALUES('x','User','1')");
    expect(await code(db.query("UPDATE activity_logs SET action='y' WHERE id=$1", [aid]))).toBe(AUDIT); expect(await code(db.query("DELETE FROM activity_logs WHERE id=$1", [aid]))).toBe(AUDIT);
  });

  // The same auth service as the in-memory tests, now on the real store.
  const admin = async () => pgStore(db).insertUser({ name: "Asha", email: "asha@x.in", passwordHash: await hashPassword(PW), role: "SUPER_ADMIN", isActive: true, failedLogins: 0, lockedUntil: null });
  it("login, session, logout and audit trail on Postgres", async () => {
    const s = pgStore(db), u = await admin(), r = await A.login(s, "ASHA@x.in", PW, "1.2.3.4");
    expect(await A.getSession(s, r.token)).toMatchObject({ id: u.id }); await A.logout(s, r.token); expect(await A.getSession(s, r.token)).toBeNull();
    expect((await db.query("SELECT action, ip FROM activity_logs WHERE user_id=$1", [u.id])).rows).toEqual([{ action: "login.ok", ip: "1.2.3.4" }]);
  });
  it("lockout persists in the database and expires", async () => {
    const s = pgStore(db), t = new Date("2026-12-01T10:00:00Z"); await admin();
    for (let i = 0; i < 5; i++) await A.login(s, "asha@x.in", "bad", undefined, t).catch(() => {});
    await expect(A.login(s, "asha@x.in", PW, undefined, new Date(t.getTime() + 60_000))).rejects.toMatchObject({ code: "LOCKED" });
    expect((await A.login(s, "asha@x.in", PW, undefined, new Date(t.getTime() + 16 * 60_000))).actor.role).toBe("SUPER_ADMIN");
  });
  it("password reset works once and signs out other sessions", async () => {
    const s = pgStore(db); await admin(); const { token } = await A.login(s, "asha@x.in", PW), tok = (await A.requestPasswordReset(s, "asha@x.in"))!;
    await A.resetPassword(s, tok, "NewStr0ngPass1"); expect(await A.getSession(s, token)).toBeNull();
    await expect(A.resetPassword(s, tok, "Another0Pass99")).rejects.toMatchObject({ code: "INVALID_TOKEN" }); expect((await A.login(s, "asha@x.in", "NewStr0ngPass1")).actor.id).toBeTruthy();
  });
  it("database rejects duplicate emails and protects the last Super Admin", async () => {
    const s = pgStore(db), u = await admin(), sa = { id: u.id, role: "SUPER_ADMIN" as const, isActive: true };
    expect(await code(s.insertUser({ name: "X", email: "ASHA@x.in", passwordHash: "h", role: "BROKER", isActive: true, failedLogins: 0, lockedUntil: null }))).toBe(UNIQUE);
    await expect(A.updateUserAccess(s, sa, u.id, { isActive: false })).rejects.toMatchObject({ code: "LAST_SUPER_ADMIN" });
  });
});
