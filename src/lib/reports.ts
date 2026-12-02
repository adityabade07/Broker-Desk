import { assertCan, can, type Actor } from "./policy";
import { deriveStatus, istToday } from "./vacancy";
import type { PropertyRow } from "./search";
export interface Column { key: string; header: string }
type Cell = string | number | null | undefined;
/** Spreadsheet formula injection: text starting with = + - @ (or tab/CR) is prefixed so Excel never evaluates it. */
const safe = (v: Cell) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v);
const csvCell = (v: Cell) => { const s = String(safe(v) ?? ""); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (cols: Column[], rows: Record<string, Cell>[]) =>
  "\uFEFF" + [cols.map(c => csvCell(c.header)).join(","), ...rows.map(r => cols.map(c => csvCell(r[c.key])).join(","))].join("\r\n"); // BOM so Excel reads UTF-8 (₹, Devanagari)
export async function toXlsx(cols: Column[], rows: Record<string, Cell>[], sheet = "Report") {
  const { default: ExcelJS } = await import("exceljs"); // loaded only when an Excel file is requested, so CSV never depends on it
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(sheet);
  ws.columns = cols.map(c => ({ header: c.header, key: c.key, width: Math.max(12, c.header.length + 2) }));
  rows.forEach(r => ws.addRow(Object.fromEntries(cols.map(c => [c.key, safe(r[c.key])]))));
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const national = (m: string) => m.replace(/^\+91/, ""); // 10 digits: no leading "+" that spreadsheets treat as a formula
/** Exports need export:run; owner/tenant contact columns are added only for actors with contact:read. Callers must also write an audit-log entry. */
export function inventoryReport(rows: PropertyRow[], actor: Actor | null, now = new Date()) {
  assertCan(actor, "export:run");
  const today = istToday(now), withContacts = can(actor, "contact:read");
  const columns: Column[] = [["code", "Property ID"], ["area", "Area"], ["subArea", "Sub-area"], ["society", "Society"], ["building", "Building"], ["wing", "Wing"], ["flat", "Flat"], ["floor", "Floor"],
    ["bhk", "Type"], ["status", "Status"], ["rent", "Rent (₹/month)"], ["salePrice", "Sale price (₹)"], ["availableFrom", "Available from"], ["moveOut", "Expected move-out"],
    ...(withContacts ? [["owner", "Owner"], ["ownerMobile", "Owner mobile"], ["tenant", "Tenant"], ["tenantMobile", "Tenant mobile"]] : [])].map(([key, header]) => ({ key, header }));
  const data = rows.map(p => {
    const open = (t: string) => p.listings.find(l => l.type === t && l.status !== "CLOSED");
    const r: Record<string, Cell> = { code: p.code, area: p.areaName, subArea: p.subAreaName, society: p.societyName, building: p.buildingName, wing: p.wingName ?? "", flat: p.flatNumber, floor: p.floor, bhk: p.bhk,
      status: deriveStatus({ isNotAvailable: p.isNotAvailable, listings: p.listings, tenancy: p.tenancy && { status: p.tenancy.status, expectedMoveOut: p.tenancy.expectedMoveOut } }, today),
      rent: open("RENT")?.price, salePrice: open("SALE")?.price, availableFrom: open("RENT")?.availableFrom ?? open("SALE")?.availableFrom ?? "", moveOut: p.tenancy?.expectedMoveOut ?? "" };
    if (withContacts) Object.assign(r, { owner: p.owners.map(o => o.name).join("; "), ownerMobile: p.owners.map(o => national(o.mobile)).join("; "), tenant: p.tenancy?.tenantName ?? "", tenantMobile: p.tenancy ? national(p.tenancy.tenantMobile) : "" });
    return r;
  });
  return { columns, rows: data };
}
/** Area-wise / society-wise / BHK-wise inventory counts (no contact data, so any logged-in report reader may see it). */
export function inventorySummary(rows: PropertyRow[], by: "areaName" | "subAreaName" | "societyName" | "bhk") {
  const m = new Map<string, number>(); rows.forEach(p => m.set(p[by], (m.get(p[by]) ?? 0) + 1));
  return { columns: [{ key: "group", header: "Group" }, { key: "flats", header: "Flats" }], rows: [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([group, flats]) => ({ group, flats })) };
}
