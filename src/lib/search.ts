import { z } from "zod";
import { istToday } from "./vacancy";
import { BHK } from "./property";
export interface PropertyRow { id: string; code: string; areaName: string; subAreaName: string; societyName: string; buildingName: string; wingName: string | null;
  flatNumber: string; floor: number; bhk: string; furnishing: string | null; isNotAvailable: boolean; createdAt: Date;
  societyAddress?: string; pincode?: string; mapsUrl?: string | null;
  carpetSqft?: number | null; builtUpSqft?: number | null; parking?: string | null; amenities?: string[];
  owners: { id?: string; name: string; mobile: string }[];
  tenancy: { tenantName: string; tenantMobile: string; status: "ACTIVE" | "NOTICE_GIVEN"; expectedMoveOut: string | null } | null;
  listings: { type: "RENT" | "SALE"; status: "AVAILABLE" | "UNDER_NEGOTIATION" | "TEMPORARILY_UNAVAILABLE" | "CLOSED"; price: number; availableFrom: string | null; deposit?: number | null; maintenance?: number | null; isNegotiable?: boolean; terms?: string | null; tenantPreference?: string | null }[] }
/** Live = flat is free, not overridden, has an AVAILABLE listing of this type, and its available-from date has arrived. */
export function isAvailableNow(p: PropertyRow, type: "RENT" | "SALE", now = new Date()) {
  if (p.isNotAvailable || p.tenancy) return false; const today = istToday(now);
  return p.listings.some(l => l.type === type && l.status === "AVAILABLE" && (!l.availableFrom || l.availableFrom <= today));
}
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess(v => (v === "" || v == null ? undefined : v), s.optional());
export const filtersSchema = z.object({ q: opt(z.string().trim().max(100)), area: opt(z.string()), subArea: opt(z.string()), society: opt(z.string()),
  bhk: z.preprocess(v => (v === "" || v == null ? undefined : Array.isArray(v) ? v : [v]), z.array(z.enum(BHK)).optional()),
  furnishing: opt(z.enum(["UNFURNISHED", "SEMI_FURNISHED", "FULLY_FURNISHED"])), mode: opt(z.enum(["AVAILABLE", "RENT", "SALE", "BOTH", "VACATING_SOON", "OCCUPIED"])),
  minPrice: opt(z.coerce.number().min(0)), maxPrice: opt(z.coerce.number().min(0)), dateFrom: opt(ymd), dateTo: opt(ymd) })
  .refine(f => f.minPrice === undefined || f.maxPrice === undefined || f.minPrice <= f.maxPrice, { path: ["maxPrice"], message: "Max budget is below min budget" })
  .refine(f => !f.dateFrom || !f.dateTo || f.dateFrom <= f.dateTo, { path: ["dateTo"], message: "End date is before start date" })
  .refine(f => (f.minPrice === undefined && f.maxPrice === undefined) || f.mode === "RENT" || f.mode === "SALE", { path: ["mode"], message: "Choose rent or sale to filter by budget" });
export type Filters = z.infer<typeof filtersSchema>;
const digits = (s: string) => s.replace(/\D/g, "");
function queryMatches(p: PropertyRow, q: string) {
  const mobiles = [...p.owners.map(o => o.mobile), p.tenancy?.tenantMobile ?? ""].map(digits);
  if (/^[\d+\s\-]+$/.test(q)) { // numbers: flat number prefix and/or part of a mobile
    const d = digits(q), flat = p.flatNumber.toLowerCase().startsWith(q.trim().toLowerCase());
    return d.length >= 6 ? mobiles.some(m => m.includes(d)) : flat || (d.length >= 4 && mobiles.some(m => m.includes(d)));
  }
  const hay = [p.code, p.areaName, p.subAreaName, p.societyName, p.buildingName, p.wingName ?? "", p.flatNumber, ...p.owners.map(o => o.name), p.tenancy?.tenantName ?? ""].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(t => hay.includes(t)); // every word must appear somewhere
}
export function matches(p: PropertyRow, f: Filters, now = new Date()): boolean {
  const eq = (a: string, b?: string) => !b || a.trim().toLowerCase() === b.trim().toLowerCase();
  if (!eq(p.areaName, f.area) || !eq(p.subAreaName, f.subArea) || !eq(p.societyName, f.society)) return false;
  if (f.bhk && !f.bhk.includes(p.bhk as any)) return false;
  if (f.furnishing && p.furnishing !== f.furnishing) return false;
  if (f.q && !queryMatches(p, f.q)) return false;
  const rent = isAvailableNow(p, "RENT", now), sale = isAvailableNow(p, "SALE", now);
  const modeOk = { AVAILABLE: rent || sale, RENT: rent, SALE: sale, BOTH: rent && sale, VACATING_SOON: !!p.tenancy && (p.tenancy.status === "NOTICE_GIVEN" || !!p.tenancy.expectedMoveOut), OCCUPIED: !!p.tenancy, undefined: true }[f.mode ?? "undefined"];
  if (!modeOk) return false;
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    const t = f.mode === "RENT" ? "RENT" : "SALE";
    if (!p.listings.some(l => l.type === t && l.status === "AVAILABLE" && (f.minPrice === undefined || l.price >= f.minPrice) && (f.maxPrice === undefined || l.price <= f.maxPrice))) return false;
  }
  if (f.dateFrom || f.dateTo) { // "becomes available in this window": a listing's available-from date or a tenant's expected move-out
    const inR = (d: string | null | undefined) => !!d && (!f.dateFrom || d >= f.dateFrom) && (!f.dateTo || d <= f.dateTo);
    if (!(inR(p.tenancy?.expectedMoveOut) || p.listings.some(l => l.status !== "CLOSED" && inR(l.availableFrom)))) return false;
  }
  return true;
}
export function paginate<T>(items: T[], page = 1, pageSize = 20) {
  const size = Math.min(Math.max(1, Math.floor(pageSize)), 100), pages = Math.max(1, Math.ceil(items.length / size)), pg = Math.min(Math.max(1, Math.floor(page)), pages);
  return { items: items.slice((pg - 1) * size, pg * size), page: pg, pages, total: items.length };
}
/** Earliest future available-from date of a free flat's open listings: an owner-reported vacancy with no tenant on record. */
export function futureListingDate(p: PropertyRow, now = new Date()): string | null {
  if (p.tenancy || p.isNotAvailable) return null; const today = istToday(now);
  return p.listings.filter(l => l.status === "AVAILABLE" && l.availableFrom && l.availableFrom > today).map(l => l.availableFrom!).sort()[0] ?? null;
}
