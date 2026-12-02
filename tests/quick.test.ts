import { describe, it, expect } from "vitest";
import { planQuickAdd, planMarkVacated, planChangeVacantDate, quickAddSchema } from "../src/lib/quick-update";
import { vacancyList, vacancyCounts, listingVacancyRows } from "../src/lib/vacancies";
import { computeDashboard } from "../src/lib/dashboard";
import type { PropertyRow } from "../src/lib/search";
const now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026 IST
const code = (f: () => unknown) => { try { f(); return "ok"; } catch (e: any) { return e.code ?? e.name; } };
const prop = { flatNumber: "302", floor: 3, bhk: "2BHK" }, owner = { fullName: "Amit Sharma", mobile: "98765 01234" };
const tenant = { fullName: "Rahul Verma", mobile: "9123456780", monthlyRent: 25000 };
const add = (availability: any, o: any = owner) => () => planQuickAdd({ property: prop, owner: o, availability }, now);

describe("quick add: vacant now / vacant from a date / occupied", () => {
  it("vacant now with rent and sale creates two available-now listings, no tenancy", () => {
    const p = planQuickAdd({ property: prop, owner, availability: { state: "VACANT_NOW", rent: 25000, deposit: 100000, salePrice: 9500000 } }, now);
    expect(p.tenancy).toBeNull(); expect(p.listings.map(l => [l.type, l.price, l.availableFrom])).toEqual([["RENT", 25000, undefined], ["SALE", 9500000, undefined]]);
    expect(p.owner).toEqual({ fullName: "Amit Sharma", mobile: "+919876501234" });
  });
  it("needs a price for vacant flats, a tenant for occupied ones, and an owner", () => {
    expect(quickAddSchema.safeParse({ property: prop, owner, availability: { state: "VACANT_NOW" } }).success).toBe(false);
    expect(quickAddSchema.safeParse({ property: prop, owner, availability: { state: "VACANT_FROM", date: "2026-12-15" } }).success).toBe(false);
    expect(quickAddSchema.safeParse({ property: prop, owner, availability: { state: "OCCUPIED" } }).success).toBe(false);
    expect(quickAddSchema.safeParse({ property: prop, owner: {}, availability: { state: "VACANT_NOW", rent: 1 } }).success).toBe(false);
    expect(quickAddSchema.safeParse({ property: prop, owner: { ownerId: "o1" }, availability: { state: "VACANT_NOW", rent: 1 } }).success).toBe(true);
  });
  it("vacant from a future date with no tenant on record keeps the date on the listing", () => {
    const p = planQuickAdd({ property: prop, owner, availability: { state: "VACANT_FROM", date: "2027-01-10", rent: 22000 } }, now);
    expect(p.tenancy).toBeNull(); expect(p.listings[0]).toMatchObject({ type: "RENT", availableFrom: "2027-01-10" });
  });
  it("vacant from a date with the current tenant creates a tenancy on notice", () => {
    const p = planQuickAdd({ property: prop, owner, availability: { state: "VACANT_FROM", date: "2026-12-15", rent: 25000, tenant } }, now);
    expect(p.tenancy).toMatchObject({ status: "NOTICE_GIVEN", expectedMoveOut: "2026-12-15", moveInDate: null, monthlyRent: 25000, tenant: { mobile: "+919123456780" } });
    expect(p.listings[0].availableFrom).toBe("2026-12-15");
  });
  it("a vacant-from date must be in the future", () => { for (const date of ["2026-11-20", "2026-01-01"]) expect(code(add({ state: "VACANT_FROM", date, rent: 1 }))).toBe("DATE_NOT_FUTURE"); });
  it("occupied flats: active, or on notice when a vacating date is known", () => {
    expect(planQuickAdd({ property: prop, owner, availability: { state: "OCCUPIED", tenant } }, now).tenancy).toMatchObject({ status: "ACTIVE", expectedMoveOut: null });
    const p = planQuickAdd({ property: prop, owner, availability: { state: "OCCUPIED", tenant: { ...tenant, moveInDate: "2025-06-01" }, vacatingOn: "2027-03-31" } }, now);
    expect(p.tenancy).toMatchObject({ status: "NOTICE_GIVEN", expectedMoveOut: "2027-03-31" }); expect(p.listings).toEqual([]);
    expect(code(add({ state: "OCCUPIED", tenant: { ...tenant, moveInDate: "2027-05-01" }, vacatingOn: "2027-03-31" }))).toBe("MOVE_IN_AFTER_MOVE_OUT");
  });
});
describe("mark vacated and change date", () => {
  const t = { status: "NOTICE_GIVEN" as const, moveInDate: "2025-06-01", expectedMoveOut: "2026-12-15", actualMoveOut: null };
  it("ends the tenancy (history kept) and relists as available now", () => {
    const r = planMarkVacated(t, "2026-11-18", { rent: 26000 }, now);
    expect(r.tenancy).toMatchObject({ status: "ENDED", actualMoveOut: "2026-11-18", expectedMoveOut: "2026-12-15" }); expect(r.listings[0]).toMatchObject({ type: "RENT", price: 26000, availableFrom: undefined });
    expect(planMarkVacated(t, "2026-11-18", undefined, now).listings).toEqual([]);
  });
  it("cannot confirm a move-out in the future, or twice", () => {
    expect(code(() => planMarkVacated(t, "2026-12-01", undefined, now))).toBe("MOVE_OUT_IN_FUTURE");
    expect(code(() => planMarkVacated(planMarkVacated(t, "2026-11-18", undefined, now).tenancy, "2026-11-19", undefined, now))).toBe("BAD_TRANSITION");
  });
  it("moves the tenancy and the listings that were waiting for the old date", () => {
    const r = planChangeVacantDate({ tenancy: t, listings: [{ type: "RENT", status: "AVAILABLE", availableFrom: "2026-12-15" }, { type: "SALE", status: "AVAILABLE", availableFrom: null }], newDate: "2026-12-31" }, now);
    expect(r.tenancy).toMatchObject({ status: "NOTICE_GIVEN", expectedMoveOut: "2026-12-31" }); expect(r.listingChanges).toEqual([{ type: "RENT", availableFrom: "2026-12-31" }]);
  });
  it("works for owner-reported vacancies with no tenancy, and refuses empty or past changes", () => {
    expect(planChangeVacantDate({ tenancy: null, listings: [{ type: "RENT", status: "AVAILABLE", availableFrom: "2027-01-10" }], newDate: "2027-01-20" }, now).listingChanges).toEqual([{ type: "RENT", availableFrom: "2027-01-20" }]);
    expect(code(() => planChangeVacantDate({ tenancy: null, listings: [], newDate: "2027-01-20" }, now))).toBe("NOTHING_TO_CHANGE");
    expect(code(() => planChangeVacantDate({ tenancy: t, listings: [], newDate: "2026-11-01" }, now))).toBe("DATE_IN_PAST");
  });
});
describe("owner-reported vacancies show up everywhere", () => {
  const P = (o: Partial<PropertyRow>): PropertyRow => ({ id: "1", code: "PR-000001", areaName: "Pune", subAreaName: "Wagholi", societyName: "Green Valley", buildingName: "Building 2", wingName: "B", flatNumber: "302", floor: 3, bhk: "2BHK", furnishing: null,
    isNotAvailable: false, createdAt: new Date("2026-01-01"), owners: [], tenancy: null, listings: [], ...o });
  const rent = (availableFrom: string | null) => ({ type: "RENT" as const, status: "AVAILABLE" as const, price: 22000, availableFrom });
  const rows = [P({ id: "a", listings: [rent("2026-12-01")] }), P({ id: "b", listings: [rent(null)] }), P({ id: "c", listings: [rent("2026-12-01")], tenancy: { tenantName: "T", tenantMobile: "+919800000000", status: "ACTIVE", expectedMoveOut: null } })];
  it("lists only free flats with a future date, labelled for the broker", () => {
    const v = listingVacancyRows(rows, now); expect(v.map(r => r.propertyId)).toEqual(["a"]); expect(v[0].label).toBe("Green Valley · Building 2/B · Flat 302");
    expect(vacancyList(v, 15, now).upcoming[0]).toMatchObject({ daysLeft: 11, bucket: "WITHIN_15" }); expect(vacancyCounts(v, now)).toMatchObject({ within15: 1, within7: 0 });
  });
  it("counts in the dashboard and its monthly chart, but not as available yet", () => {
    const d = computeDashboard(rows, { areas: 1, subAreas: 1, societies: 1, buildings: 1 }, now);
    expect(d.stats).toMatchObject({ upcomingVacancies: 1, availableForRent: 1 }); expect(d.charts.vacanciesByMonth).toEqual({ "2026-12": 1 });
  });
});
