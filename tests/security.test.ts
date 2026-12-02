import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { sendMail, resetEmail } from "../src/lib/mailer";
import { planAgreementNotifications } from "../src/lib/agreements";
import { migrate } from "../src/db/migrate";
import { tooMany, record } from "../src/db/rate-limit";
import { runDailyReminders } from "../src/db/reminders";
import { applyQuickAdd } from "../src/db/quick-add";
import { planQuickAdd } from "../src/lib/quick-update";
const now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026 IST

describe("mailer", () => {
  const mail = { to: "a@x.in", subject: "Hi", text: "Body" };
  it("posts to Resend with the key and sender", async () => {
    let call: any; const f = (async (url: string, init: any) => { call = { url, init }; return { ok: true, status: 200 }; }) as any;
    await sendMail(mail, { RESEND_API_KEY: "k", MAIL_FROM: "Desk <d@x.in>" }, f);
    expect(call.url).toBe("https://api.resend.com/emails"); expect(call.init.headers.Authorization).toBe("Bearer k"); expect(JSON.parse(call.init.body)).toMatchObject({ from: "Desk <d@x.in>", to: ["a@x.in"], subject: "Hi" });
  });
  it("surfaces provider failures and a missing sender", async () => {
    await expect(sendMail(mail, { RESEND_API_KEY: "k", MAIL_FROM: "d@x.in" }, (async () => ({ ok: false, status: 422 })) as any)).rejects.toThrow("422");
    await expect(sendMail(mail, { RESEND_API_KEY: "k" }, (async () => ({ ok: true })) as any)).rejects.toThrow("MAIL_FROM");
  });
  it("refuses to run unconfigured in production, writes to a file in tests", async () => {
    await expect(sendMail(mail, { NODE_ENV: "production" })).rejects.toThrow("not configured");
    const f = join(mkdtempSync(join(tmpdir(), "mail-")), "out.jsonl"); await sendMail(mail, { DEV_MAIL_FILE: f }); expect(JSON.parse(readFileSync(f, "utf8"))).toEqual(mail);
  });
  it("reset email carries the link", () => expect(resetEmail("Asha", "https://app/reset?token=abc").text).toContain("https://app/reset?token=abc"));
});
describe("agreement reminders", () => {
  const row = (agreementEnd: string, expectedMoveOut: string | null = null) => ({ tenancyId: "t1", label: "Green Valley · Flat 302", agreementEnd, expectedMoveOut });
  it.each([["2027-03-01", 0], ["2027-01-04", 1], ["2026-12-30", 1], ["2026-12-14", 1], ["2026-11-27", 1], ["2026-11-20", 1], ["2026-11-01", 1]])("ends %s sends %i", (d, n) => expect(planAgreementNotifications([row(d)], ["u"], new Set(), now)).toHaveLength(n));
  it("uses the tightest threshold, is idempotent and words it", () => {
    const [n] = planAgreementNotifications([row("2026-12-01")], ["u"], new Set(), now); expect(n.refKey).toBe("agreement:t1:2026-12-01:15"); expect(n.message).toBe("Green Valley · Flat 302: rental agreement ends in 11 days (1 Dec 2026). Time to discuss renewal.");
    expect(planAgreementNotifications([row("2026-12-01")], ["u"], new Set(["u|" + n.refKey]), now)).toHaveLength(0);
  });
  it("skips tenants who are leaving before the agreement ends", () => { expect(planAgreementNotifications([row("2026-12-01", "2026-11-30")], ["u"], new Set(), now)).toHaveLength(0); expect(planAgreementNotifications([row("2026-12-01", "2027-01-15")], ["u"], new Set(), now)).toHaveLength(1); });
});
const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("rate limit and reminder job on PostgreSQL", () => {
  let db: pg.Pool;
  beforeAll(async () => { db = new pg.Pool({ connectionString: url }); await migrate(db); });
  afterAll(() => db.end());
  beforeEach(async () => { await db.query("TRUNCATE users, areas, owners, tenants, login_attempts RESTART IDENTITY CASCADE; ALTER SEQUENCE property_seq RESTART"); });
  it("counts attempts per ip and kind inside the window only", async () => {
    for (let i = 0; i < 3; i++) await record(db, "1.1.1.1", "LOGIN_FAIL");
    await db.query("INSERT INTO login_attempts(ip,kind,created_at) VALUES('1.1.1.1','LOGIN_FAIL', now() - interval '2 hours')");
    expect(await tooMany(db, "1.1.1.1", "LOGIN_FAIL", 3, 15)).toBe(true); expect(await tooMany(db, "1.1.1.1", "LOGIN_FAIL", 4, 15)).toBe(false);
    expect(await tooMany(db, "2.2.2.2", "LOGIN_FAIL", 1, 15)).toBe(false); expect(await tooMany(db, "1.1.1.1", "RESET_REQUEST", 1, 15)).toBe(false);
  });
  it("creates each reminder once per user and again only when dates change", async () => {
    const one = async (q: string, p: any[] = []) => (await db.query(q + " RETURNING id", p)).rows[0].id as string;
    await one("INSERT INTO users(name,email,password_hash,role) VALUES('A','a@x.in','h','BROKER')"); await one("INSERT INTO users(name,email,password_hash,role,is_active) VALUES('B','b@x.in','h','EMPLOYEE',true)"); await one("INSERT INTO users(name,email,password_hash,is_active) VALUES('C','c@x.in','h',false)");
    const area = await one("INSERT INTO areas(name) VALUES('Pune')"), sub = await one("INSERT INTO sub_areas(area_id,name) VALUES($1,'Wagholi')", [area]), soc = await one("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Green Valley','Survey 12, Wagholi','412207')", [sub]);
    const b = await one("INSERT INTO buildings(society_id,name) VALUES($1,'Main')", [soc]), ctx = { societyId: soc, buildingId: b, wingId: null, actorId: (await db.query("SELECT id FROM users LIMIT 1")).rows[0].id };
    const plan = (flat: string, date: string) => planQuickAdd({ property: { flatNumber: flat, floor: 1, bhk: "2BHK" }, owner: { fullName: "Amit", mobile: "9876501234" }, availability: { state: "VACANT_FROM", date, rent: 20000, tenant: { fullName: "Rahul", mobile: "9123456780", monthlyRent: 20000 } } }, now);
    await applyQuickAdd(db, plan("101", "2026-11-26"), ctx); await applyQuickAdd(db, plan("102", "2027-06-01"), ctx);
    await db.query("UPDATE tenancies SET agreement_start='2025-12-02', agreement_end='2026-12-20' WHERE property_id = (SELECT id FROM properties WHERE flat_number='102')");
    expect((await runDailyReminders(db, now)).created).toBe(4);   // 2 active users x (flat 101 leaving in 6 days + flat 102 agreement ending in 30 days while the tenant stays on)
    expect((await runDailyReminders(db, now)).created).toBe(0);   // running again creates nothing
    expect((await db.query("SELECT DISTINCT kind FROM notifications ORDER BY kind")).rows).toEqual([{ kind: "AGREEMENT_EXPIRING" }, { kind: "VACANCY_APPROACHING" }]);
    expect((await db.query("SELECT count(*)::int AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE NOT u.is_active")).rows[0].n).toBe(0); // inactive users are never notified
    const later = new Date("2026-11-26T08:30:00Z");                // 101 is now due today (tighter threshold = new reminder); 102 is still inside the same 30-day band
    expect((await runDailyReminders(db, later)).created).toBe(2);
  });
});
