import { describe, it, expect } from "vitest";
import { parseListingForm, checkListingSave, planMoveIn, planSold, planOwnerSave, LifecycleError } from "../src/lib/lifecycle";
const now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026 IST
const code = (f: () => unknown) => { try { f(); return "ok"; } catch (e: any) { return e.code ?? e.name; } };
const details = (f: () => unknown) => { try { f(); return []; } catch (e: any) { return e.details ?? []; } };

describe("listing form", () => {
  it("accepts rent with a status, and defaults to available", () => {
    expect(parseListingForm({ type: "RENT", price: 25000, deposit: 100000, status: "UNDER_NEGOTIATION" })).toMatchObject({ status: "UNDER_NEGOTIATION", listing: { type: "RENT", price: 25000 } });
    expect(parseListingForm({ type: "SALE", price: 9500000 }).status).toBe("AVAILABLE");
  });
  it("rejects bad prices, unknown statuses, rent-only fields on a sale", () => {
    expect(code(() => parseListingForm({ type: "RENT", price: 0 }))).toBe("ZodError"); expect(code(() => parseListingForm({ type: "RENT", price: 1, status: "CLOSED" }))).toBe("ZodError");
    expect(code(() => parseListingForm({ type: "SALE", price: 1, deposit: 5 }))).toBe("ZodError");
  });
  it("a rent listing on an occupied flat needs a date after the move-out", () => {
    const l = parseListingForm({ type: "RENT", price: 20000 }).listing, t = { expectedMoveOut: "2026-12-15" };
    expect(code(() => checkListingSave(l, t))).toBe("AVAILABLE_FROM_REQUIRED"); expect(code(() => checkListingSave({ ...l, availableFrom: "2026-12-01" }, t))).toBe("BEFORE_MOVE_OUT");
    expect(code(() => checkListingSave({ ...l, availableFrom: "2026-12-15" }, t))).toBe("ok"); expect(code(() => checkListingSave(l, null))).toBe("ok");
  });
});
describe("new tenant moves in", () => {
  const base = { tenant: { fullName: "Priya Nair", mobile: "9000000001" }, tenancy: { moveInDate: "2026-12-01", monthlyRent: 25000, deposit: 75000 } };
  it("creates an active tenancy, or one on notice when a move-out is known", () => {
    expect(planMoveIn(base, [], now)).toMatchObject({ tenant: { mobile: "+919000000001" }, tenancy: { status: "ACTIVE", moveInDate: "2026-12-01" } });
    expect(planMoveIn({ ...base, tenancy: { ...base.tenancy, expectedMoveOut: "2027-10-31" } }, [], now).tenancy.status).toBe("NOTICE_GIVEN");
  });
  it("needs a move-in date, a valid mobile and a positive rent", () => {
    expect(code(() => planMoveIn({ ...base, tenancy: { monthlyRent: 25000 } }, [], now))).toBe("ZodError"); expect(code(() => planMoveIn({ ...base, tenant: { fullName: "P", mobile: "123" } }, [], now))).toBe("ZodError");
    expect(code(() => planMoveIn({ ...base, tenancy: { ...base.tenancy, monthlyRent: 0 } }, [], now))).toBe("ZodError");
  });
  it("refuses when someone is still in the flat or the dates overlap history", () => {
    expect(code(() => planMoveIn(base, [{ status: "ACTIVE", actualMoveOut: null }], now))).toBe("OPEN_TENANCY_EXISTS");
    expect(code(() => planMoveIn(base, [{ status: "ENDED", actualMoveOut: "2026-12-10" }], now))).toBe("MOVE_IN_OVERLAPS_HISTORY");
    expect(code(() => planMoveIn(base, [{ status: "ENDED", actualMoveOut: "2026-11-30" }], now))).toBe("ok");
  });
  it("catches typos in dates", () => {
    expect(code(() => planMoveIn({ ...base, tenancy: { ...base.tenancy, moveInDate: "2062-12-01" } }, [], now))).toBe("MOVE_IN_TOO_FAR");
    expect(code(() => planMoveIn({ ...base, tenancy: { ...base.tenancy, agreementStart: "2026-12-01", agreementEnd: "2026-11-01" } }, [], now))).toBe("ZodError");
  });
});
describe("flat sold", () => {
  it("defaults to today and normalises the new owner", () => expect(planSold({ newOwner: { fullName: "Sunil Rao", mobile: "98765 43210" } }, now)).toEqual({ soldOn: "2026-11-20", newOwner: { fullName: "Sunil Rao", mobile: "+919876543210" } }));
  it("new owner is optional, but a future sale date or bad mobile is refused", () => {
    expect(planSold({}, now).newOwner).toBeNull(); expect(code(() => planSold({ soldOn: "2026-12-01" }, now))).toBe("SOLD_IN_FUTURE"); expect(code(() => planSold({ newOwner: { fullName: "Sunil", mobile: "12" } }, now))).toBe("ZodError");
  });
});
describe("owners of a flat", () => {
  const one = [{ ownerId: "a", name: "Amit", share: null, isPrimary: true }], two = [{ ownerId: "a", name: "Amit", share: 60, isPrimary: true }, { ownerId: "b", name: "Neha", share: 40, isPrimary: false }];
  it("adds a co-owner with shares that total 100", () => {
    const r = planOwnerSave(one, { shares: { a: 60 }, primaryId: "a", removeIds: [], add: { fullName: "Neha Rao", mobile: "9000000005", share: 40 } });
    expect(r.keep).toEqual([{ ownerId: "a", share: 60, isPrimary: true }]); expect(r.add).toMatchObject({ mobile: "+919000000005", share: 40, isPrimary: false }); expect(r.end).toEqual([]);
  });
  it("rejects shares that don't total 100, or are given for only some owners", () => {
    expect(details(() => planOwnerSave(one, { shares: { a: 60 }, primaryId: "a", removeIds: [], add: { fullName: "Neha Rao", mobile: "9000000005", share: 30 } }))).toContain("Ownership shares must be given for every owner and total 100%");
    expect(code(() => planOwnerSave(one, { shares: { a: 60 }, primaryId: "a", removeIds: [], add: { fullName: "Neha Rao", mobile: "9000000005" } }))).toBe("OWNER_ERRORS");
  });
  it("needs exactly one primary", () => {
    expect(details(() => planOwnerSave(two, { shares: { a: 60, b: 40 }, primaryId: "zzz", removeIds: [], add: undefined }))).toContain("Exactly one owner must be primary");
    expect(code(() => planOwnerSave(two, { shares: { a: 60, b: 40 }, primaryId: "b", removeIds: [] }))).toBe("ok");
  });
  it("removing the primary needs another primary; removing everyone is refused", () => {
    expect(details(() => planOwnerSave(two, { shares: { b: 100 }, primaryId: "a", removeIds: ["a"] }))).toContain("Exactly one owner must be primary");
    expect(planOwnerSave(two, { shares: { b: 100 }, primaryId: "b", removeIds: ["a"] })).toMatchObject({ end: ["a"], keep: [{ ownerId: "b", share: 100, isPrimary: true }] });
    expect(code(() => planOwnerSave(two, { shares: {}, primaryId: "a", removeIds: ["a", "b"] }))).toBe("LAST_OWNER");
  });
  it("replaces an owner outright (a sale): old ends, new one is primary", () => {
    const r = planOwnerSave(one, { shares: {}, primaryId: "__new__", removeIds: ["a"], add: { fullName: "Sunil Rao", mobile: "9000000006" } });
    expect(r).toMatchObject({ end: ["a"], keep: [], add: { isPrimary: true, share: null } });
  });
  it("catches an existing owner added twice, and a missing name or mobile", () => {
    expect(details(() => planOwnerSave(one, { shares: {}, primaryId: "a", removeIds: [], add: { ownerId: "a" } }))).toContain("The same owner is listed twice");
    expect(code(() => planOwnerSave(one, { shares: {}, primaryId: "a", removeIds: [], add: { fullName: "N" } }))).toBe("ZodError");
  });
});
