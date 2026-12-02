import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import pg from "pg";
import { migrate } from "../src/db/migrate";
import { applyQuickAdd, applyMarkVacated, applyChangeVacantDate, isDuplicateFlat } from "../src/db/quick-add";
import { planQuickAdd } from "../src/lib/quick-update";
const url = process.env.TEST_DATABASE_URL, now = new Date("2026-11-20T08:30:00Z");
describe.skipIf(!url)("quick add on PostgreSQL", () => {
  let db: pg.Pool, ctx: { societyId: string; buildingId: string; wingId: string | null; actorId: string };
  beforeAll(async () => { db = new pg.Pool({ connectionString: url }); await migrate(db); });
  afterAll(() => db.end());
  beforeEach(async () => {
    await db.query("TRUNCATE users, areas, owners, tenants, notifications, activity_logs RESTART IDENTITY CASCADE; ALTER SEQUENCE property_seq RESTART");
    const one = async (q: string, p: any[] = []) => (await db.query(q + " RETURNING id", p)).rows[0].id as string;
    const actorId = await one("INSERT INTO users(name,email,password_hash,role) VALUES('Asha','a@x.in','h','BROKER')"), area = await one("INSERT INTO areas(name) VALUES('Pune')");
    const sub = await one("INSERT INTO sub_areas(area_id,name) VALUES($1,'Wagholi')", [area]), society = await one("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Green Valley','Survey 12, Wagholi','412207')", [sub]);
    const b = await one("INSERT INTO buildings(society_id,name) VALUES($1,'Building 2')", [society]), w = await one("INSERT INTO wings(building_id,name) VALUES($1,'B')", [b]);
    ctx = { societyId: society, buildingId: b, wingId: w, actorId };
  });
  const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows;
  const prop = (flatNumber: string) => ({ flatNumber, floor: 3, bhk: "2BHK" }), owner = { fullName: "Amit Sharma", mobile: "9876501234" };
  const add = (flat: string, availability: any, o: any = owner) => applyQuickAdd(db, planQuickAdd({ property: prop(flat), owner: o, availability }, now), ctx);

  it("vacant now: flat, primary owner and available-now listings in one go", async () => {
    const r = await add("302", { state: "VACANT_NOW", rent: 25000, salePrice: 9500000 });
    expect(r.code).toBe("PR-000001");
    expect(await q("SELECT is_primary, share_percent::int AS s FROM property_owners")).toEqual([{ is_primary: true, s: 100 }]);
    expect(await q("SELECT type, available_from FROM property_listings ORDER BY type")).toEqual([{ type: "RENT", available_from: null }, { type: "SALE", available_from: null }]);
    expect((await q("SELECT action FROM activity_logs")).map(x => x.action)).toEqual(["property.created"]);
  });
  it("vacant from a future date with the current tenant", async () => {
    await add("303", { state: "VACANT_FROM", date: "2026-12-15", rent: 25000, tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
    expect(await q("SELECT status, expected_move_out::text AS eo, move_in_date FROM tenancies")).toEqual([{ status: "NOTICE_GIVEN", eo: "2026-12-15", move_in_date: null }]);
    expect(await q("SELECT available_from::text AS af FROM property_listings")).toEqual([{ af: "2026-12-15" }]);
  });
  it("reuses an owner with the same mobile instead of duplicating", async () => {
    await add("301", { state: "VACANT_NOW", rent: 1000 }); await add("302", { state: "VACANT_NOW", rent: 1000 }, { fullName: "A. Sharma", mobile: "+91 98765 01234" });
    expect(await q("SELECT count(*)::int AS n FROM owners")).toEqual([{ n: 1 }]); expect(await q("SELECT count(*)::int AS n FROM property_owners")).toEqual([{ n: 2 }]);
  });
  it("a duplicate flat fails cleanly and leaves nothing behind", async () => {
    await add("302", { state: "VACANT_NOW", rent: 1000 });
    const err = await add("302", { state: "VACANT_FROM", date: "2026-12-15", rent: 2000, tenant: { fullName: "Priya Nair", mobile: "9000000001", monthlyRent: 2000 } }, { fullName: "New Owner", mobile: "9000000002" }).catch(e => e);
    expect(isDuplicateFlat(err)).toBe(true);
    expect(await q("SELECT count(*)::int AS n FROM owners")).toEqual([{ n: 1 }]); expect(await q("SELECT count(*)::int AS n FROM tenants")).toEqual([{ n: 0 }]); expect(await q("SELECT count(*)::int AS n FROM properties")).toEqual([{ n: 1 }]);
  });
  it("mark vacated: history kept, waiting listing becomes available now, flat can take a new tenant", async () => {
    const r = await add("304", { state: "VACANT_FROM", date: "2026-12-15", rent: 25000, tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
    const tid = (await q("SELECT id FROM tenancies"))[0].id;
    await applyMarkVacated(db, tid, "2026-11-18", { rent: 26000 }, ctx.actorId, now);
    expect(await q("SELECT status, actual_move_out::text AS a FROM tenancies")).toEqual([{ status: "ENDED", a: "2026-11-18" }]);
    expect(await q("SELECT price::int AS p, available_from FROM property_listings WHERE status<>'CLOSED'")).toEqual([{ p: 26000, available_from: null }]);
    await db.query("INSERT INTO tenancies(property_id,tenant_id,monthly_rent) VALUES($1,(SELECT id FROM tenants LIMIT 1),26000)", [r.propertyId]);
    expect(await q("SELECT count(*)::int AS n FROM tenancies")).toEqual([{ n: 2 }]);
  });
  it("change vacant date moves the tenancy and its waiting listing together", async () => {
    const r = await add("305", { state: "VACANT_FROM", date: "2026-12-15", rent: 25000, salePrice: 9000000, tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
    await applyChangeVacantDate(db, r.propertyId, "2026-12-31", ctx.actorId, now);
    expect(await q("SELECT expected_move_out::text AS eo FROM tenancies")).toEqual([{ eo: "2026-12-31" }]);
    expect(await q("SELECT type, available_from::text AS af FROM property_listings ORDER BY type")).toEqual([{ type: "RENT", af: "2026-12-31" }, { type: "SALE", af: "2026-12-31" }]);
  });
});
