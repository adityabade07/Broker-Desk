import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import pg from "pg";
import { migrate } from "../src/db/migrate";
import { applyQuickAdd, applyMarkVacated, isDuplicateFlat } from "../src/db/quick-add";
import { applySaveListing, applyCloseListing, applyMoveIn, applyMarkSold, applySaveOwners, applyArchiveFlat, updateSociety, moveSociety, archiveSociety, renameBuilding, renameWing } from "../src/db/lifecycle";
import { loadPropertyRows, loadHierarchy } from "../src/db/queries";
import { planQuickAdd } from "../src/lib/quick-update";
const url = process.env.TEST_DATABASE_URL, now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026 IST

describe.skipIf(!url)("flat lifecycle on PostgreSQL", () => {
  let db: pg.Pool, ctx: { societyId: string; buildingId: string; wingId: string | null; actorId: string }, S: { wagholi: string; bakori: string; wing: string };
  beforeAll(async () => { db = new pg.Pool({ connectionString: url }); await migrate(db); });
  afterAll(() => db.end());
  beforeEach(async () => {
    await db.query("TRUNCATE users, areas, owners, tenants, notifications, activity_logs RESTART IDENTITY CASCADE; ALTER SEQUENCE property_seq RESTART");
    const one = async (q: string, p: any[] = []) => (await db.query(q + " RETURNING id", p)).rows[0].id as string;
    const actorId = await one("INSERT INTO users(name,email,password_hash,role) VALUES('Asha','a@x.in','h','BROKER')"), area = await one("INSERT INTO areas(name) VALUES('Pune')");
    const wagholi = await one("INSERT INTO sub_areas(area_id,name) VALUES($1,'Wagholi')", [area]), bakori = await one("INSERT INTO sub_areas(area_id,name) VALUES($1,'Bakori Road')", [area]);
    const society = await one("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Green Valley','Survey 12, Wagholi','412207')", [wagholi]), b = await one("INSERT INTO buildings(society_id,name) VALUES($1,'Main')", [society]);
    ctx = { societyId: society, buildingId: b, wingId: null, actorId }; S = { wagholi, bakori, wing: await one("INSERT INTO wings(building_id,name) VALUES($1,'B')", [b]) };
  });
  const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: any) => e.code ?? e.name);
  const AMIT = { fullName: "Amit Sharma", mobile: "9876501234" };
  const add = (flat: string, availability: any, owner: any = AMIT) => applyQuickAdd(db, planQuickAdd({ property: { flatNumber: flat, floor: 1, bhk: "2BHK" }, owner, availability }, now), ctx);
  const vacant = (flat: string, extra: any = {}, owner: any = AMIT) => add(flat, { state: "VACANT_NOW", rent: 20000, ...extra }, owner);
  const ls = (pid: string) => q("SELECT type, status, closed_reason, price::int AS price, deposit::int AS deposit, available_from::text AS af, closed_at IS NOT NULL AS closed FROM property_listings WHERE property_id = $1 ORDER BY type, created_at", [pid]);
  const own = (pid: string) => q("SELECT o.full_name AS name, po.is_primary AS p, po.share_percent::int AS s, po.ended_on::text AS ended FROM property_owners po JOIN owners o ON o.id = po.owner_id WHERE po.property_id = $1 ORDER BY o.full_name", [pid]);
  const rowFor = async (pid: string) => (await loadPropertyRows(db, pid))[0];

  describe("listings", () => {
    it("adds a sale listing and edits the rent listing in place", async () => {
      const { propertyId: p } = await vacant("101");
      await applySaveListing(db, p, { type: "SALE", price: 5_000_000, isNegotiable: false }, ctx.actorId);
      await applySaveListing(db, p, { type: "RENT", price: 22000, deposit: 60000, maintenance: 1500, status: "UNDER_NEGOTIATION" }, ctx.actorId);
      expect(await ls(p)).toEqual([{ type: "RENT", status: "UNDER_NEGOTIATION", closed_reason: null, price: 22000, deposit: 60000, af: null, closed: false }, { type: "SALE", status: "AVAILABLE", closed_reason: null, price: 5000000, deposit: null, af: null, closed: false }]);
    });
    it("refuses bad values and leaves the listing untouched", async () => {
      const { propertyId: p } = await vacant("101"), before = await ls(p);
      for (const bad of [{ type: "RENT", price: 0 }, { type: "SALE", price: 100, deposit: 5 }, { type: "RENT", price: 100, status: "CLOSED" }]) expect(await code(applySaveListing(db, p, bad, ctx.actorId))).toBe("ZodError");
      expect(await ls(p)).toEqual(before);
    });
    it("a rent listing on an occupied flat needs a date on or after the move-out", async () => {
      const { propertyId: p } = await add("102", { state: "OCCUPIED", vacatingOn: "2026-12-15", tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
      expect(await code(applySaveListing(db, p, { type: "RENT", price: 26000 }, ctx.actorId))).toBe("AVAILABLE_FROM_REQUIRED");
      expect(await code(applySaveListing(db, p, { type: "RENT", price: 26000, availableFrom: "2026-12-01" }, ctx.actorId))).toBe("BEFORE_MOVE_OUT");
      expect(await code(applySaveListing(db, p, { type: "RENT", price: 26000, availableFrom: "2026-12-15" }, ctx.actorId))).toBe("ok");
    });
    it("closing keeps the history, and a flat can be listed again afterwards", async () => {
      const { propertyId: p } = await vacant("101", { salePrice: 5_000_000 });
      await applyCloseListing(db, p, "SALE", "WITHDRAWN", ctx.actorId);
      expect((await ls(p)).find(l => l.type === "SALE")).toMatchObject({ status: "CLOSED", closed_reason: "WITHDRAWN", closed: true });
      expect(await code(applyCloseListing(db, p, "SALE", "WITHDRAWN", ctx.actorId))).toBe("NOT_FOUND");
      await applySaveListing(db, p, { type: "SALE", price: 5_500_000 }, ctx.actorId);
      expect((await ls(p)).filter(l => l.type === "SALE").map(l => l.status)).toEqual(["CLOSED", "AVAILABLE"]);
    });
  });

  describe("a new tenant moves in", () => {
    const priya = { tenant: { fullName: "Priya Nair", mobile: "9000000001" }, tenancy: { moveInDate: "2026-06-01", monthlyRent: 25000, deposit: 75000, agreementStart: "2026-06-01", agreementEnd: "2027-04-30" } };
    it("starts the tenancy, closes only the rent listing as rented, and refuses a second tenant", async () => {
      const { propertyId: p } = await vacant("101", { salePrice: 5_000_000 });
      await applyMoveIn(db, p, priya, ctx.actorId, now);
      expect(await q("SELECT status, move_in_date::text AS mi, agreement_end::text AS ae FROM tenancies")).toEqual([{ status: "ACTIVE", mi: "2026-06-01", ae: "2027-04-30" }]);
      expect(await ls(p)).toMatchObject([{ type: "RENT", status: "CLOSED", closed_reason: "RENTED" }, { type: "SALE", status: "AVAILABLE" }]);
      expect(await code(applyMoveIn(db, p, { ...priya, tenant: { fullName: "Karan Mehta", mobile: "9000000002" } }, ctx.actorId, now))).toBe("OPEN_TENANCY_EXISTS");
      expect((await q("SELECT count(*)::int AS n FROM tenants"))[0].n).toBe(1);   // the failed attempt left nothing behind
    });
    it("an invalid form changes nothing, not even the listing", async () => {
      const { propertyId: p } = await vacant("101");
      expect(await code(applyMoveIn(db, p, { ...priya, tenant: { fullName: "Priya Nair", mobile: "123" } }, ctx.actorId, now))).toBe("ZodError");
      expect((await ls(p))[0].status).toBe("AVAILABLE"); expect((await q("SELECT count(*)::int AS n FROM tenancies"))[0].n).toBe(0);
    });
    it("after a move-out, the next tenant can come in; overlapping dates are refused and the same person is reused", async () => {
      const { propertyId: p } = await vacant("101"); await applyMoveIn(db, p, priya, ctx.actorId, now);
      await applyMarkVacated(db, (await q("SELECT id FROM tenancies"))[0].id, "2026-11-18", undefined, ctx.actorId, now);
      expect(await code(applyMoveIn(db, p, { ...priya, tenancy: { monthlyRent: 26000, moveInDate: "2026-11-10" } }, ctx.actorId, now))).toBe("MOVE_IN_OVERLAPS_HISTORY");
      expect(await code(applyMoveIn(db, p, { ...priya, tenancy: { monthlyRent: 26000, moveInDate: "2026-11-25" } }, ctx.actorId, now))).toBe("ok");
      expect(await q("SELECT status FROM tenancies ORDER BY created_at")).toEqual([{ status: "ENDED" }, { status: "ACTIVE" }]); expect((await q("SELECT count(*)::int AS n FROM tenants"))[0].n).toBe(1);
    });
  });

  describe("a flat is sold", () => {
    it("closes both listings, moves ownership to the buyer, and keeps the previous owner as history", async () => {
      const { propertyId: p } = await vacant("101", { salePrice: 5_000_000 });
      await applyMarkSold(db, p, { newOwner: { fullName: "Sunil Rao", mobile: "9000000003" } }, ctx.actorId, now);
      expect(await ls(p)).toMatchObject([{ type: "RENT", status: "CLOSED", closed_reason: "WITHDRAWN" }, { type: "SALE", status: "CLOSED", closed_reason: "SOLD" }]);
      expect(await own(p)).toEqual([{ name: "Amit Sharma", p: false, s: 100, ended: "2026-11-20" }, { name: "Sunil Rao", p: true, s: 100, ended: null }]);
      expect((await rowFor(p)).owners.map(o => o.name)).toEqual(["Sunil Rao"]);
      expect((await q("SELECT count(*)::int AS n FROM property_owners WHERE ended_on IS NULL AND is_primary"))[0].n).toBe(1);
    });
    it("reuses a buyer who is already an owner; without a buyer the owners stay; a future date is refused", async () => {
      const a = await vacant("101", { salePrice: 5_000_000 }), b = await vacant("102", { salePrice: 6_000_000 }, { fullName: "Sunil Rao", mobile: "9000000003" });
      await applyMarkSold(db, a.propertyId, { newOwner: { fullName: "S. Rao", mobile: "+91 90000 00003" } }, ctx.actorId, now);
      expect((await q("SELECT count(*)::int AS n FROM owners"))[0].n).toBe(2);
      await applyMarkSold(db, b.propertyId, {}, ctx.actorId, now); expect((await rowFor(b.propertyId)).owners.map(o => o.name)).toEqual(["Sunil Rao"]);
      expect(await code(applyMarkSold(db, b.propertyId, { soldOn: "2026-12-25" }, ctx.actorId, now))).toBe("SOLD_IN_FUTURE");
    });
    it("a sold flat keeps its tenant", async () => {
      const { propertyId: p } = await add("103", { state: "OCCUPIED", tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
      await applyMarkSold(db, p, { newOwner: { fullName: "Sunil Rao", mobile: "9000000003" } }, ctx.actorId, now);
      expect((await rowFor(p)).tenancy?.tenantName).toBe("Rahul Verma");
    });
  });

  describe("owners of a flat", () => {
    it("adds a co-owner, switches the primary, removes and re-adds an owner, and always has one primary", async () => {
      const { propertyId: p } = await vacant("101"), a = (await q("SELECT id FROM owners"))[0].id;
      await applySaveOwners(db, p, { shares: { [a]: 60 }, primaryId: a, removeIds: [], add: { fullName: "Neha Rao", mobile: "9000000005", share: 40 } }, ctx.actorId, now);
      expect(await own(p)).toEqual([{ name: "Amit Sharma", p: true, s: 60, ended: null }, { name: "Neha Rao", p: false, s: 40, ended: null }]);
      const n = (await q("SELECT id FROM owners WHERE full_name = 'Neha Rao'"))[0].id;
      await applySaveOwners(db, p, { shares: { [a]: 60, [n]: 40 }, primaryId: n, removeIds: [] }, ctx.actorId, now);
      await applySaveOwners(db, p, { shares: { [n]: 100 }, primaryId: n, removeIds: [a] }, ctx.actorId, now);
      expect((await own(p)).find(o => o.name === "Amit Sharma")).toMatchObject({ ended: "2026-11-20", p: false });
      await applySaveOwners(db, p, { shares: { [n]: 50 }, primaryId: n, removeIds: [], add: { fullName: "Amit Sharma", mobile: "98765 01234", share: 50 } }, ctx.actorId, now);
      expect(await own(p)).toEqual([{ name: "Amit Sharma", p: false, s: 50, ended: null }, { name: "Neha Rao", p: true, s: 50, ended: null }]); expect((await q("SELECT count(*)::int AS n FROM owners"))[0].n).toBe(2);
    });
    it("refuses bad share totals or no owners, leaving the saved owners unchanged", async () => {
      const { propertyId: p } = await vacant("101"), a = (await q("SELECT id FROM owners"))[0].id, before = await own(p);
      expect(await code(applySaveOwners(db, p, { shares: { [a]: 60 }, primaryId: a, removeIds: [], add: { fullName: "Neha Rao", mobile: "9000000005", share: 30 } }, ctx.actorId, now))).toBe("OWNER_ERRORS");
      expect(await code(applySaveOwners(db, p, { shares: {}, primaryId: a, removeIds: [a] }, ctx.actorId, now))).toBe("LAST_OWNER");
      expect(await own(p)).toEqual(before); expect((await q("SELECT count(*)::int AS n FROM owners"))[0].n).toBe(1);
    });
  });

  describe("archive and restore", () => {
    it("refuses while a tenant lives there; archiving frees the flat number; restoring can't create a duplicate", async () => {
      const t = await add("101", { state: "OCCUPIED", tenant: { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 } });
      expect(await code(applyArchiveFlat(db, t.propertyId, true, "typo", ctx.actorId))).toBe("HAS_TENANT");
      const { propertyId: p } = await vacant("102"); await applyArchiveFlat(db, p, true, "added by mistake", ctx.actorId);
      expect((await loadPropertyRows(db)).map(r => r.flatNumber)).toEqual(["101"]);
      expect(await code(vacant("102"))).toBe("ok");
      expect(isDuplicateFlat(await applyArchiveFlat(db, p, false, null, ctx.actorId).catch(e => e))).toBe(true);
      expect((await q("SELECT archived_at IS NOT NULL AS a FROM properties WHERE id = $1", [p]))[0].a).toBe(true);
      expect(await code(applySaveListing(db, p, { type: "RENT", price: 1 }, ctx.actorId))).toBe("ARCHIVED");
    });
    it("restoring a flat brings it back", async () => {
      const { propertyId: p } = await vacant("101"); await applyArchiveFlat(db, p, true, null, ctx.actorId); await applyArchiveFlat(db, p, false, null, ctx.actorId);
      expect((await loadPropertyRows(db)).map(r => r.flatNumber)).toEqual(["101"]);
    });
  });

  describe("societies, buildings and wings", () => {
    it("edits a society, and refuses a bad pincode or a name already used in that sub-area", async () => {
      await db.query("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Palm Court','Wagholi, Pune','412207')", [S.wagholi]);
      await updateSociety(db, ctx.societyId, { name: "Green Valley Phase 2", address: "Survey 12/B, Wagholi", pincode: "412207", managerName: "R. Patil", contactNumber: "020 2712 3456" }, ctx.actorId);
      expect((await q("SELECT name, manager_name, contact_number FROM societies WHERE id = $1", [ctx.societyId]))[0]).toEqual({ name: "Green Valley Phase 2", manager_name: "R. Patil", contact_number: "02027123456" });
      expect(await code(updateSociety(db, ctx.societyId, { name: "Green Valley", address: "Survey 12/B, Wagholi", pincode: "012345" }, ctx.actorId))).toBe("ZodError");
      expect(await code(updateSociety(db, ctx.societyId, { name: "palm court", address: "Survey 12/B, Wagholi", pincode: "412207" }, ctx.actorId))).toBe("23505");
    });
    it("moves a society to another sub-area only when confirmed, keeping its flats", async () => {
      await vacant("101");
      expect(await code(moveSociety(db, ctx.societyId, S.bakori, false, ctx.actorId))).toBe("CONFIRMATION_REQUIRED"); expect(await code(moveSociety(db, ctx.societyId, S.wagholi, true, ctx.actorId))).toBe("SAME_SUBAREA");
      await db.query("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'green valley','Bakori Road, Pune','412207')", [S.bakori]);
      expect(await code(moveSociety(db, ctx.societyId, S.bakori, true, ctx.actorId))).toBe("NAME_CONFLICT");
      await db.query("UPDATE societies SET name = 'Other' WHERE sub_area_id = $1", [S.bakori]);
      await moveSociety(db, ctx.societyId, S.bakori, true, ctx.actorId); expect((await loadPropertyRows(db))[0]).toMatchObject({ subAreaName: "Bakori Road", flatNumber: "101" });
    });
    it("archives a society only when no active flats remain", async () => {
      const { propertyId: p } = await vacant("101");
      await expect(archiveSociety(db, ctx.societyId, ctx.actorId)).rejects.toMatchObject({ code: "BLOCKED", details: [expect.stringContaining("1 flat")] });
      await applyArchiveFlat(db, p, true, null, ctx.actorId); await archiveSociety(db, ctx.societyId, ctx.actorId); expect(await loadHierarchy(db)).toEqual([]);
    });
    it("renames buildings and wings, and refuses duplicate names within the same parent", async () => {
      const b2 = (await q("INSERT INTO buildings(society_id,name) VALUES($1,'Tower 2') RETURNING id", [ctx.societyId]))[0].id;
      await renameBuilding(db, ctx.buildingId, { name: "Tower 1", floors: 12 }, ctx.actorId); expect((await q("SELECT name, floors FROM buildings WHERE id = $1", [ctx.buildingId]))[0]).toEqual({ name: "Tower 1", floors: 12 });
      expect(await code(renameBuilding(db, b2, { name: "tower 1" }, ctx.actorId))).toBe("23505"); // case-insensitive, like societies and flats
      expect(await code(renameBuilding(db, b2, { name: "Tower 1" }, ctx.actorId))).toBe("23505");
      await renameWing(db, S.wing, { name: "Wing B" }, ctx.actorId); expect((await q("SELECT name FROM wings WHERE id = $1", [S.wing]))[0].name).toBe("Wing B");
      expect(await code(renameWing(db, S.wing, { name: "  " }, ctx.actorId))).toBe("ZodError");
    });
  });

  it("the database itself refuses an ended owner marked primary, and a close reason on an open listing", async () => {
    const { propertyId: p } = await vacant("101");
    expect(await code(db.query("UPDATE property_owners SET ended_on = '2026-01-01' WHERE property_id = $1", [p]))).toBe("23514");
    expect(await code(db.query("UPDATE property_listings SET closed_reason = 'SOLD' WHERE property_id = $1", [p]))).toBe("23514");
  });
});
