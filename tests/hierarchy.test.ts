import { describe, it, expect } from "vitest";
import { generateFlats, planBulkCreate, flatKey, validateSocietyMove, deletionCheck } from "../src/lib/hierarchy";
import { propertySchema, listingSchema, checkNewListing, validateOwners, formatINR, formatINRCompact, propertyCode } from "../src/lib/property";
const code = (f: () => unknown) => { try { f(); return "ok"; } catch (e: any) { return e.code ?? e.name; } };

describe("bulk flat generation", () => {
  it("floor+unit numbering", () => { const g = generateFlats({ floors: 3, flatsPerFloor: 4 }); expect(g).toHaveLength(12); expect([g[0].flatNumber, g[11].flatNumber]).toEqual(["101", "304"]); expect(g[11].floor).toBe(3); });
  it("ground floor uses G prefix", () => expect(generateFlats({ floors: 2, flatsPerFloor: 2, startFloor: 0 }).map(f => f.flatNumber)).toEqual(["G01", "G02", "101", "102"]));
  it("two-digit floors", () => expect(generateFlats({ floors: 1, flatsPerFloor: 3, startFloor: 12 }).map(f => f.flatNumber)).toEqual(["1201", "1202", "1203"]));
  it("sequential numbering", () => expect(generateFlats({ floors: 2, flatsPerFloor: 2, pattern: "SEQUENTIAL" }).map(f => f.flatNumber)).toEqual(["1", "2", "3", "4"]));
  it.each([[0, 4], [101, 4], [3, 0], [3, 21], [2.5, 2]])("rejects floors=%s per floor=%s", (floors, flatsPerFloor) => expect(code(() => generateFlats({ floors, flatsPerFloor }))).toBe("INVALID_LAYOUT"));
  it("skips existing flats case-insensitively and is idempotent", () => {
    const g = generateFlats({ floors: 1, flatsPerFloor: 3 });
    const existing = new Set([flatKey("b1", "w1", "102")]);
    const r = planBulkCreate(g, "b1", "w1", existing);
    expect(r.skipped).toEqual(["102"]); expect(r.toCreate.map(f => f.flatNumber)).toEqual(["101", "103"]);
    r.toCreate.forEach(f => existing.add(flatKey("b1", "w1", f.flatNumber)));
    expect(planBulkCreate(g, "b1", "w1", existing).toCreate).toHaveLength(0);
  });
  it("same flat number is allowed in a different wing", () => expect(flatKey("b1", "A", "101")).not.toBe(flatKey("b1", "B", "101")));
  it("flat key ignores case and spaces", () => expect(flatKey("b1", null, " g01 ")).toBe(flatKey("b1", null, "G01")));
});
describe("society move", () => {
  const base = { society: { name: "Green Valley", subAreaId: "s1" }, targetSubAreaId: "s2", targetSocietyNames: ["Palm Court"], confirmed: true };
  it("allows a confirmed move", () => expect(code(() => validateSocietyMove(base))).toBe("ok"));
  it("requires confirmation", () => expect(code(() => validateSocietyMove({ ...base, confirmed: false }))).toBe("CONFIRMATION_REQUIRED"));
  it("rejects same sub-area and name clashes", () => {
    expect(code(() => validateSocietyMove({ ...base, targetSubAreaId: "s1" }))).toBe("SAME_SUBAREA");
    expect(code(() => validateSocietyMove({ ...base, targetSocietyNames: [" green valley "] }))).toBe("NAME_CONFLICT");
  });
});
describe("deletion checks", () => {
  it("blocks when properties exist (archive instead)", () => expect(deletionCheck("society", { children: 0, properties: 3 })).toMatchObject({ allowed: false, reason: expect.stringContaining("archive") }));
  it("blocks when children exist", () => expect(deletionCheck("area", { children: 2, properties: 0 })).toMatchObject({ allowed: false, reason: expect.stringContaining("sub-areas") }));
  it("allows empty entities", () => expect(deletionCheck("wing", { children: 0, properties: 0 })).toEqual({ allowed: true }));
});
describe("property schema", () => {
  const ok = { flatNumber: " 302 ", floor: 3, bhk: "2BHK" };
  it("accepts and trims", () => expect(propertySchema.parse(ok)).toMatchObject({ flatNumber: "302", amenities: [] }));
  it("rejects bad BHK, negative floor, built-up < carpet", () => {
    expect(propertySchema.safeParse({ ...ok, bhk: "9BHK" }).success).toBe(false);
    expect(propertySchema.safeParse({ ...ok, floor: -1 }).success).toBe(false);
    expect(propertySchema.safeParse({ ...ok, carpetSqft: 900, builtUpSqft: 800 }).success).toBe(false);
    expect(propertySchema.safeParse({ ...ok, carpetSqft: 800, builtUpSqft: 950 }).success).toBe(true);
  });
});
describe("listings", () => {
  const rent = listingSchema.parse({ type: "RENT", price: 25000, deposit: 100000, availableFrom: "2026-12-15" });
  const sale = listingSchema.parse({ type: "SALE", price: 9500000 });
  it("validates price and rejects rent-only fields on sale", () => {
    expect(listingSchema.safeParse({ type: "RENT", price: 0 }).success).toBe(false);
    expect(listingSchema.safeParse({ type: "SALE", price: 100, deposit: 5 }).success).toBe(false);
    expect(listingSchema.safeParse({ type: "RENT", price: 100, availableFrom: "15/12/2026" }).success).toBe(false);
  });
  it("rent and sale can coexist; duplicates of one type cannot", () => {
    expect(code(() => checkNewListing(sale, { openTypes: ["RENT"] }))).toBe("ok");
    expect(code(() => checkNewListing(rent, { openTypes: ["RENT"] }))).toBe("DUPLICATE_LISTING");
  });
  it("rent on an occupied flat needs a date at or after move-out", () => {
    const t = { expectedMoveOut: "2026-12-15" };
    expect(code(() => checkNewListing({ ...rent, availableFrom: undefined }, { openTypes: [], tenancy: t }))).toBe("AVAILABLE_FROM_REQUIRED");
    expect(code(() => checkNewListing({ ...rent, availableFrom: "2026-12-01" }, { openTypes: [], tenancy: t }))).toBe("BEFORE_MOVE_OUT");
    expect(code(() => checkNewListing(rent, { openTypes: [], tenancy: t }))).toBe("ok");
  });
});
describe("owners", () => {
  it("accepts one primary and shares totalling 100", () => expect(validateOwners([{ ownerId: "a", isPrimary: true, sharePercent: 60 }, { ownerId: "b", isPrimary: false, sharePercent: 40 }])).toEqual([]));
  it("flags none, duplicates, two primaries, bad shares", () => {
    expect(validateOwners([])).toHaveLength(1);
    expect(validateOwners([{ ownerId: "a", isPrimary: true }, { ownerId: "a", isPrimary: false }])).toContain("The same owner is listed twice");
    expect(validateOwners([{ ownerId: "a", isPrimary: true }, { ownerId: "b", isPrimary: true }])).toContain("Exactly one owner must be primary");
    expect(validateOwners([{ ownerId: "a", isPrimary: true, sharePercent: 50 }, { ownerId: "b", isPrimary: false }])).toHaveLength(1);
    expect(validateOwners([{ ownerId: "a", isPrimary: true, sharePercent: 50 }, { ownerId: "b", isPrimary: false, sharePercent: 40 }])).toHaveLength(1);
  });
});
describe("formatting", () => {
  it("uses Indian grouping", () => { expect(formatINR(25000)).toBe("₹25,000"); expect(formatINR(1250000)).toBe("₹12,50,000"); });
  it("compacts to lakh/crore", () => { expect(formatINRCompact(9500000)).toBe("₹95 L"); expect(formatINRCompact(12500000)).toBe("₹1.25 Cr"); expect(formatINRCompact(25000)).toBe("₹25,000"); });
  it("pads property codes", () => expect(propertyCode(123)).toBe("PR-000123"));
});
