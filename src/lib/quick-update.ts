import { z } from "zod";
import { propertySchema, listingSchema, checkNewListing, type ListingInput } from "./property";
import { tenantSchema, giveNotice, endTenancy, type TenancyLite } from "./tenancy";
import { mobileSchema } from "./phone";
import { istToday } from "./vacancy";
export type QCode = "DATE_NOT_FUTURE" | "MOVE_IN_AFTER_MOVE_OUT" | "MOVE_OUT_IN_FUTURE" | "DATE_IN_PAST" | "NOTHING_TO_CHANGE" | "OWNER_NOT_FOUND" | "NOT_FOUND";
export class QuickError extends Error { constructor(public code: QCode) { super(code); } }
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(s => !Number.isNaN(Date.parse(s)), "Invalid date");
const prices = { rent: z.number().positive().max(10_000_000).optional(), salePrice: z.number().positive().max(10_000_000_000).optional(), deposit: z.number().min(0).max(100_000_000).optional(), maintenance: z.number().min(0).max(1_000_000).optional() };
const tenantIn = tenantSchema.pick({ fullName: true, mobile: true, altMobile: true }).extend({ monthlyRent: z.number().positive().max(10_000_000), moveInDate: ymd.optional(), deposit: z.number().min(0).max(100_000_000).optional() });
export const quickAddSchema = z.object({
  property: propertySchema,
  owner: z.union([z.object({ ownerId: z.string().min(1) }), z.object({ fullName: z.string().trim().min(2).max(100), mobile: mobileSchema })]),
  availability: z.discriminatedUnion("state", [
    z.object({ state: z.literal("VACANT_NOW"), ...prices }),
    z.object({ state: z.literal("VACANT_FROM"), date: ymd, ...prices, tenant: tenantIn.optional() }),
    z.object({ state: z.literal("OCCUPIED"), tenant: tenantIn, vacatingOn: ymd.optional() }),
  ]),
}).superRefine((v, ctx) => { const a = v.availability; if (a.state !== "OCCUPIED" && !a.rent && !a.salePrice) ctx.addIssue({ code: "custom", path: ["availability", "rent"], message: "Enter an expected rent or sale price (an estimate is fine)" }); });
export interface QuickTenancy { tenant: { fullName: string; mobile: string; altMobile?: string }; status: "ACTIVE" | "NOTICE_GIVEN"; moveInDate: string | null; expectedMoveOut: string | null; monthlyRent: number; deposit?: number }
export interface QuickPlan { property: z.infer<typeof propertySchema>; owner: { ownerId: string } | { fullName: string; mobile: string }; listings: ListingInput[]; tenancy: QuickTenancy | null }
export interface RelistInput { rent?: number; salePrice?: number; deposit?: number; maintenance?: number }
function buildListings(a: RelistInput, availableFrom: string | null): ListingInput[] {
  const out: ListingInput[] = [], from = availableFrom ?? undefined;
  if (a.rent) out.push(listingSchema.parse({ type: "RENT", price: a.rent, deposit: a.deposit, maintenance: a.maintenance, availableFrom: from }));
  if (a.salePrice) out.push(listingSchema.parse({ type: "SALE", price: a.salePrice, availableFrom: from }));
  return out;
}
/** One form, three situations: vacant now, vacant from a future date (tenant known or not), or occupied (optionally with a vacating date). */
export function planQuickAdd(raw: unknown, now = new Date()): QuickPlan {
  const d = quickAddSchema.parse(raw), a = d.availability, today = istToday(now);
  let availableFrom: string | null = null, tenancy: QuickTenancy | null = null;
  if (a.state === "VACANT_FROM") { if (a.date <= today) throw new QuickError("DATE_NOT_FUTURE"); availableFrom = a.date; }
  if (a.state !== "VACANT_NOW" && a.tenant) {
    const out = a.state === "OCCUPIED" ? a.vacatingOn ?? null : a.date;
    if (a.tenant.moveInDate && out && out < a.tenant.moveInDate) throw new QuickError("MOVE_IN_AFTER_MOVE_OUT");
    tenancy = { tenant: { fullName: a.tenant.fullName, mobile: a.tenant.mobile, altMobile: a.tenant.altMobile }, status: out ? "NOTICE_GIVEN" : "ACTIVE", moveInDate: a.tenant.moveInDate ?? null, expectedMoveOut: out, monthlyRent: a.tenant.monthlyRent, deposit: a.tenant.deposit };
  }
  const listings = a.state === "OCCUPIED" ? [] : buildListings(a, availableFrom);
  for (const l of listings) checkNewListing(l, { openTypes: [], tenancy: tenancy && { expectedMoveOut: tenancy.expectedMoveOut } });
  return { property: d.property, owner: d.owner, listings, tenancy };
}
/** Broker confirms the tenant has actually left: the tenancy ends (history kept) and the flat can be re-listed as available now. */
export function planMarkVacated<T extends TenancyLite>(t: T, actualMoveOut: string, relist?: RelistInput, now = new Date()) {
  if (actualMoveOut > istToday(now)) throw new QuickError("MOVE_OUT_IN_FUTURE");
  return { tenancy: endTenancy(t, actualMoveOut), listings: relist ? buildListings(relist, null) : [] };
}
/** "The tenant is now leaving on a different date": moves the notice and any listing that was waiting for the old date. */
export function planChangeVacantDate(a: { tenancy?: TenancyLite | null; listings: { type: "RENT" | "SALE"; status: string; availableFrom: string | null }[]; newDate: string }, now = new Date()) {
  if (a.newDate < istToday(now)) throw new QuickError("DATE_IN_PAST");
  const open = a.listings.filter(l => l.status !== "CLOSED" && l.availableFrom);
  const oldDate = a.tenancy?.expectedMoveOut ?? open.map(l => l.availableFrom!).sort()[0] ?? null;
  const tenancy = a.tenancy ? giveNotice(a.tenancy, a.newDate) : null;
  const listingChanges = open.filter(l => l.availableFrom === oldDate).map(l => ({ type: l.type, availableFrom: a.newDate }));
  if (!tenancy && !listingChanges.length) throw new QuickError("NOTHING_TO_CHANGE");
  return { tenancy, listingChanges };
}
