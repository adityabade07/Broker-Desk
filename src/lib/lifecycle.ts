import { z } from "zod";
import { listingSchema, checkNewListing, validateOwners, type ListingInput } from "./property";
import { tenantSchema, tenancySchema, planNewTenancy } from "./tenancy";
import { mobileSchema } from "./phone";
import { istToday } from "./vacancy";
import { addDays } from "./followups";
export type LCode = "SOLD_IN_FUTURE" | "OWNER_ERRORS" | "LAST_OWNER" | "HAS_TENANT" | "MOVE_IN_TOO_FAR" | "ARCHIVED" | "BLOCKED";
export class LifecycleError extends Error { constructor(public code: LCode, public details: string[] = []) { super(code); } }
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(s => !Number.isNaN(Date.parse(s)), "Invalid date");

// ---- listings -------------------------------------------------------------------------------------------------
export const LISTING_STATUS = ["AVAILABLE", "UNDER_NEGOTIATION", "TEMPORARILY_UNAVAILABLE"] as const;
/** One form for both new and existing listings: price, terms and the availability status the broker chooses. */
export function parseListingForm(raw: Record<string, unknown>) {
  const { status, ...rest } = raw;
  return { listing: listingSchema.parse(rest), status: z.enum(LISTING_STATUS, { errorMap: () => ({ message: "Choose a valid status" }) }).default("AVAILABLE").parse(status) };
}
export const checkListingSave = (l: ListingInput, tenancy: { expectedMoveOut: string | null } | null) => checkNewListing(l, { openTypes: [], tenancy });

// ---- a new tenant moves into a flat ---------------------------------------------------------------------------
const moveInSchema = z.object({
  tenant: tenantSchema.pick({ fullName: true, mobile: true, altMobile: true }),
  tenancy: tenancySchema.refine(t => !!t.moveInDate, { path: ["moveInDate"], message: "Enter the move-in date" }),
});
/** The previous tenancy must already be ended, dates can't overlap history, and a typo like year 2062 is caught. */
export function planMoveIn(raw: unknown, existing: { status: "ACTIVE" | "NOTICE_GIVEN" | "ENDED"; actualMoveOut: string | null }[], now = new Date()) {
  const d = moveInSchema.parse(raw), moveIn = d.tenancy.moveInDate!;
  if (moveIn > addDays(istToday(now), 365)) throw new LifecycleError("MOVE_IN_TOO_FAR");
  planNewTenancy(moveIn, existing);
  return { tenant: d.tenant, tenancy: { ...d.tenancy, moveInDate: moveIn, status: d.tenancy.expectedMoveOut ? ("NOTICE_GIVEN" as const) : ("ACTIVE" as const) } };
}

// ---- a flat is sold -------------------------------------------------------------------------------------------
const soldSchema = z.object({ soldOn: ymd.optional(), newOwner: z.union([z.object({ ownerId: z.string().min(1) }), z.object({ fullName: z.string().trim().min(2).max(100), mobile: mobileSchema })]).optional() });
export function planSold(raw: unknown, now = new Date()) {
  const d = soldSchema.parse(raw), today = istToday(now), soldOn = d.soldOn ?? today;
  if (soldOn > today) throw new LifecycleError("SOLD_IN_FUTURE");
  return { soldOn, newOwner: d.newOwner ?? null };
}

// ---- owners of a flat: shares, primary, add, remove -----------------------------------------------------------
export interface OwnerLink { ownerId: string; name: string; share: number | null; isPrimary: boolean }
export interface OwnerForm { shares: Record<string, number | undefined>; primaryId: string; removeIds: string[]; add?: { ownerId?: string; fullName?: string; mobile?: string; share?: number } }
const NEW = "__new__";
/** Pure check of the whole owner list after the broker's changes: exactly one primary, no duplicates, shares all-or-none totalling 100. */
export function planOwnerSave(current: OwnerLink[], f: OwnerForm) {
  const removed = new Set(f.removeIds), keep = current.filter(o => !removed.has(o.ownerId));
  const wantsAdd = !!(f.add && (f.add.ownerId || f.add.fullName || f.add.mobile));
  if (!keep.length && !wantsAdd) throw new LifecycleError("LAST_OWNER");
  const after: { ownerId: string; sharePercent?: number; isPrimary: boolean }[] = keep.map(o => ({ ownerId: o.ownerId, sharePercent: f.shares[o.ownerId], isPrimary: o.ownerId === f.primaryId }));
  let add: { ownerId?: string; fullName?: string; mobile?: string; share?: number } | null = null;
  if (wantsAdd) {
    add = f.add!.ownerId ? { ownerId: f.add!.ownerId, share: f.add!.share } : { ...z.object({ fullName: z.string().trim().min(2, "Enter the co-owner’s name").max(100), mobile: mobileSchema }).parse({ fullName: f.add!.fullName, mobile: f.add!.mobile }), share: f.add!.share };
    after.push({ ownerId: add.ownerId ?? NEW, sharePercent: add.share, isPrimary: f.primaryId === NEW });
  }
  const errs = validateOwners(after); if (errs.length) throw new LifecycleError("OWNER_ERRORS", errs);
  return { keep: after.filter(a => a.ownerId !== NEW && !(add?.ownerId === a.ownerId)).map(a => ({ ownerId: a.ownerId, share: a.sharePercent ?? null, isPrimary: a.isPrimary })), end: current.filter(o => removed.has(o.ownerId)).map(o => o.ownerId), add: add && { ...add, share: add.share ?? null, isPrimary: f.primaryId === NEW || (!!add.ownerId && f.primaryId === add.ownerId) } };
}
