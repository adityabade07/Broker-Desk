import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { areaSchema, societySchema, pincodeSchema, isPunePincode, planSeed } from "../src/lib/geo";
import { filtersSchema, matches, isAvailableNow, paginate, type PropertyRow } from "../src/lib/search";
import { computeDashboard } from "../src/lib/dashboard";
import { toCsv, toXlsx, inventoryReport, inventorySummary } from "../src/lib/reports";
import { deriveStatus } from "../src/lib/vacancy";
const now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026, 14:00 IST
const P = (o: Partial<PropertyRow> = {}): PropertyRow => ({ id: "1", code: "PR-000001", areaName: "Pune", subAreaName: "Wagholi", societyName: "Green Valley", buildingName: "Building 2", wingName: "B", flatNumber: "302", floor: 3, bhk: "2BHK",
  furnishing: "SEMI_FURNISHED", isNotAvailable: false, createdAt: new Date("2026-01-01T00:00:00Z"), owners: [{ name: "Amit Sharma", mobile: "+919876501234" }], tenancy: null, listings: [], ...o });
const L = (type: "RENT" | "SALE", price: number, extra: any = {}) => ({ type, status: "AVAILABLE" as const, price, availableFrom: null, ...extra });
const F = (f: any) => filtersSchema.parse(f);

describe("Pune setup and geo validation", () => {
  it("first run creates Pune with Wagholi and Bakori Road; second run creates nothing", () => {
    const r = planSeed([]); expect(r.createAreas.map(a => a.name)).toEqual(["Pune"]); expect(r.createSubAreas.map(s => s.name)).toEqual(["Wagholi", "Bakori Road"]);
    expect(planSeed([{ name: "pune", subAreas: ["WAGHOLI", "bakori road"] }])).toEqual({ createAreas: [], createSubAreas: [] });
    expect(planSeed([{ name: "Pune", subAreas: ["Wagholi"] }]).createSubAreas).toEqual([{ area: "Pune", name: "Bakori Road" }]);
  });
  it("pincodes", () => { expect(pincodeSchema.safeParse("412207").success).toBe(true); expect(["012345", "4122", "41220A"].every(p => !pincodeSchema.safeParse(p).success)).toBe(true); expect(isPunePincode("412207")).toBe(true); expect(isPunePincode("400001")).toBe(false); });
  it("society needs address and pincode; maps link must be Google Maps; landline contacts allowed", () => {
    const ok = { subAreaId: "s1", name: "Green Valley", address: "Survey 12, Wagholi, Pune", pincode: "412207" };
    expect(societySchema.safeParse(ok).success).toBe(true);
    expect(societySchema.parse({ ...ok, contactNumber: "020 2712 3456" }).contactNumber).toBe("02027123456");
    expect(societySchema.safeParse({ ...ok, mapsUrl: "https://maps.app.goo.gl/abc123" }).success).toBe(true);
    expect(societySchema.safeParse({ ...ok, mapsUrl: "https://www.google.com/maps/place/Wagholi" }).success).toBe(true);
    expect(societySchema.safeParse({ ...ok, mapsUrl: "https://evil.example/maps" }).success).toBe(false);
    expect(societySchema.safeParse({ ...ok, mapsUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(areaSchema.safeParse({ name: "P" }).success).toBe(false);
  });
});
describe("availability", () => {
  it("live only when free, not overridden, listed, and the date has arrived", () => {
    expect(isAvailableNow(P({ listings: [L("RENT", 25000)] }), "RENT", now)).toBe(true);
    expect(isAvailableNow(P({ listings: [L("RENT", 25000, { availableFrom: "2026-11-20" })] }), "RENT", now)).toBe(true);
    expect(isAvailableNow(P({ listings: [L("RENT", 25000, { availableFrom: "2026-12-01" })] }), "RENT", now)).toBe(false);
    expect(isAvailableNow(P({ listings: [L("RENT", 25000)], isNotAvailable: true }), "RENT", now)).toBe(false);
    expect(isAvailableNow(P({ listings: [L("RENT", 25000)], tenancy: { tenantName: "R", tenantMobile: "+919800000000", status: "ACTIVE", expectedMoveOut: null } }), "RENT", now)).toBe(false);
    expect(isAvailableNow(P({ listings: [L("SALE", 1, { status: "UNDER_NEGOTIATION" })] }), "SALE", now)).toBe(false);
  });
  it("derived status ignores future-dated listings", () => {
    expect(deriveStatus({ isNotAvailable: false, listings: [{ type: "RENT", status: "AVAILABLE", availableFrom: "2026-12-01" }] }, "2026-11-20")).toBe("VACANT");
    expect(deriveStatus({ isNotAvailable: false, listings: [{ type: "RENT", status: "AVAILABLE", availableFrom: "2026-11-20" }] }, "2026-11-20")).toBe("AVAILABLE_RENT");
  });
});
describe("search and filters", () => {
  const t = { tenantName: "Rahul Verma", tenantMobile: "+919123456780", status: "NOTICE_GIVEN" as const, expectedMoveOut: "2026-12-15" };
  it("treats empty form fields as unset and a single bhk as a list", () => { const f = F({ q: "", bhk: "2BHK", mode: "", minPrice: "" }); expect(f).toMatchObject({ bhk: ["2BHK"] }); expect(f.q).toBeUndefined(); expect(f.minPrice).toBeUndefined(); });
  it("rejects budget without rent/sale, reversed ranges and bad values", () => {
    expect(filtersSchema.safeParse({ minPrice: "100" }).success).toBe(false);
    expect(filtersSchema.safeParse({ mode: "RENT", minPrice: "500", maxPrice: "100" }).success).toBe(false);
    expect(filtersSchema.safeParse({ dateFrom: "2026-12-10", dateTo: "2026-12-01" }).success).toBe(false);
    expect(filtersSchema.safeParse({ bhk: "9BHK" }).success).toBe(false);
  });
  it("text search needs every word, across hierarchy, owner and tenant", () => {
    const p = P({ tenancy: t });
    for (const q of ["green wagholi", "amit", "rahul", "pr-000001", "building 2 b"]) expect(matches(p, F({ q }), now)).toBe(true);
    for (const q of ["bakori", "green bakori"]) expect(matches(p, F({ q }), now)).toBe(false);
  });
  it("numbers match flat prefix or mobile fragments", () => {
    const p = P({ tenancy: t });
    expect(matches(p, F({ q: "302" }), now)).toBe(true); expect(matches(p, F({ q: "30" }), now)).toBe(true); expect(matches(p, F({ q: "303" }), now)).toBe(false);
    expect(matches(p, F({ q: "9876501234" }), now)).toBe(true); expect(matches(p, F({ q: "+91 98765 01234" }), now)).toBe(true);
    expect(matches(p, F({ q: "91234" }), now)).toBe(true); // tenant mobile
    expect(matches(p, F({ q: "98" }), now)).toBe(false);   // too short to be a mobile fragment
  });
  it("area, sub-area, society, bhk, furnishing", () => {
    const p = P();
    expect(matches(p, F({ area: "pune", subArea: "WAGHOLI", society: "green valley", bhk: ["2BHK", "3BHK"], furnishing: "SEMI_FURNISHED" }), now)).toBe(true);
    expect(matches(p, F({ subArea: "Bakori Road" }), now)).toBe(false); expect(matches(p, F({ bhk: ["1BHK"] }), now)).toBe(false); expect(matches(p, F({ furnishing: "UNFURNISHED" }), now)).toBe(false);
  });
  it("modes: rent, sale, both, vacating soon, occupied", () => {
    const both = P({ listings: [L("RENT", 25000), L("SALE", 9500000)] }), rentOnly = P({ listings: [L("RENT", 25000)] }), vac = P({ tenancy: t });
    expect([both, rentOnly, vac].map(p => matches(p, F({ mode: "RENT" }), now))).toEqual([true, true, false]);
    expect([both, rentOnly, vac].map(p => matches(p, F({ mode: "SALE" }), now))).toEqual([true, false, false]);
    expect([both, rentOnly, vac].map(p => matches(p, F({ mode: "BOTH" }), now))).toEqual([true, false, false]);
    expect([both, vac].map(p => matches(p, F({ mode: "VACATING_SOON" }), now))).toEqual([false, true]);
    expect([both, vac].map(p => matches(p, F({ mode: "OCCUPIED" }), now))).toEqual([false, true]);
  });
  it("budget applies to the chosen listing type", () => {
    const p = P({ listings: [L("RENT", 25000), L("SALE", 9500000)] });
    expect(matches(p, F({ mode: "RENT", minPrice: 20000, maxPrice: 30000 }), now)).toBe(true);
    expect(matches(p, F({ mode: "RENT", maxPrice: 20000 }), now)).toBe(false);
    expect(matches(p, F({ mode: "SALE", minPrice: 9000000, maxPrice: 10000000 }), now)).toBe(true);
  });
  it("date range finds flats becoming available (move-out or listing date)", () => {
    const p = P({ tenancy: t }), q = P({ listings: [L("RENT", 20000, { availableFrom: "2027-01-05" })] });
    expect(matches(p, F({ dateFrom: "2026-12-01", dateTo: "2026-12-31" }), now)).toBe(true);
    expect(matches(p, F({ dateFrom: "2027-01-01", dateTo: "2027-01-31" }), now)).toBe(false);
    expect(matches(q, F({ dateFrom: "2027-01-01", dateTo: "2027-01-31" }), now)).toBe(true);
  });
  it("paginates safely", () => {
    const xs = Array.from({ length: 45 }, (_, i) => i);
    expect(paginate(xs, 3, 20)).toMatchObject({ page: 3, pages: 3, total: 45 }); expect(paginate(xs, 3, 20).items).toHaveLength(5);
    expect(paginate(xs, 99, 20).page).toBe(3); expect(paginate(xs, -4, 1000).items).toHaveLength(45); expect(paginate([], 1, 20)).toMatchObject({ pages: 1, total: 0 });
  });
});
describe("dashboard", () => {
  const T = (moveOut: string | null) => ({ tenantName: "T", tenantMobile: "+919800000000", status: "ACTIVE" as const, expectedMoveOut: moveOut });
  const rows = [P({ id: "a", createdAt: new Date("2026-11-10T00:00:00Z"), listings: [L("RENT", 25000), L("SALE", 9500000)] }),
    P({ id: "b", subAreaName: "Bakori Road", bhk: "1BHK", tenancy: T(null) }),
    P({ id: "c", tenancy: T("2026-12-15"), listings: [L("RENT", 25000, { availableFrom: "2026-12-15" })] }),
    P({ id: "d", isNotAvailable: true }),
    P({ id: "e", subAreaName: "Bakori Road", bhk: "1BHK", tenancy: T("2026-11-10") }),
    P({ id: "f", subAreaName: "Bakori Road", bhk: "1BHK", listings: [L("SALE", 5000000, { status: "UNDER_NEGOTIATION" })] })];
  const d = computeDashboard(rows, { areas: 1, subAreas: 2, societies: 1, buildings: 1 }, now);
  it("derives every statistic from the rows", () => expect(d.stats).toEqual({ areas: 1, subAreas: 2, societies: 1, buildings: 1, totalFlats: 6, availableForRent: 1, availableForSale: 1, occupied: 3,
    upcomingVacancies: 1, overdueVacancies: 1, vacant: 2, underNegotiation: 1, recentlyAdded: 1 }));
  it("builds chart data", () => {
    expect(d.charts.rentAvailableBySubArea).toEqual({ Wagholi: 1 }); expect(d.charts.saleAvailableByArea).toEqual({ Pune: 1 });
    expect(d.charts.occupiedVsVacant).toEqual({ occupied: 3, vacant: 2, unavailable: 1 }); expect(d.charts.vacanciesByMonth).toEqual({ "2026-12": 1 }); expect(d.charts.inventoryByBhk).toEqual({ "2BHK": 3, "1BHK": 3 });
  });
  it("is all zeros with no data (no fake numbers)", () => expect(Object.values(computeDashboard([], { areas: 0, subAreas: 0, societies: 0, buildings: 0 }, now).stats).every(v => v === 0)).toBe(true));
});
describe("reports", () => {
  const broker = { id: "u", role: "BROKER" as const, isActive: true }, emp = { id: "e", role: "EMPLOYEE" as const, isActive: true };
  it("CSV escapes, adds a BOM, and neutralises formulas", () => {
    const csv = toCsv([{ key: "a", header: "A" }, { key: "b", header: "B" }], [{ a: "x,y", b: 'say "hi"' }, { a: "=SUM(A1)", b: 25000 }, { a: "-5 offer", b: null }]);
    expect(csv).toBe('\uFEFFA,B\r\n"x,y","say ""hi"""\r\n\'=SUM(A1),25000\r\n\'-5 offer,');
  });
  it("only roles with export permission can build an inventory report", () => {
    expect(() => inventoryReport([P()], emp, now)).toThrow(); expect(() => inventoryReport([P()], null, now)).toThrow(); expect(() => inventoryReport([P()], broker, now)).not.toThrow();
  });
  it("inventory rows carry status, prices and 10-digit mobiles", () => {
    const r = inventoryReport([P({ listings: [L("RENT", 25000), L("SALE", 9500000)] })], broker, now);
    expect(r.rows[0]).toMatchObject({ code: "PR-000001", status: "AVAILABLE_RENT_AND_SALE", rent: 25000, salePrice: 9500000, ownerMobile: "9876501234" });
    expect(toCsv(r.columns, r.rows)).toContain("9876501234");
  });
  it("summary counts by sub-area", () => expect(inventorySummary([P(), P(), P({ subAreaName: "Bakori Road" })], "subAreaName").rows).toEqual([{ group: "Wagholi", flats: 2 }, { group: "Bakori Road", flats: 1 }]));
  it("Excel export round-trips and keeps formulas as plain text", async () => {
    const buf = await toXlsx([{ key: "a", header: "Society" }, { key: "b", header: "Rent" }], [{ a: "Green Valley", b: 25000 }, { a: "=1+1", b: 1 }]);
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any); const ws = wb.getWorksheet("Report")!;
    expect(ws.getRow(1).getCell(1).value).toBe("Society"); expect(ws.getRow(2).getCell(2).value).toBe(25000); expect(ws.getRow(3).getCell(1).value).toBe("'=1+1");
  });
});
