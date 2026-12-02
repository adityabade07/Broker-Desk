import { z } from "zod";
import { mobileSchema, normalizeIndianMobile } from "./phone";
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(s => !Number.isNaN(Date.parse(s)), "Invalid date");
export const tenantSchema = z.object({ fullName: z.string().trim().min(2).max(100), mobile: mobileSchema, altMobile: mobileSchema.optional(),
  email: z.string().trim().toLowerCase().email().optional(), emergencyContact: z.string().max(200).optional(), notes: z.string().max(2000).optional() });
export const tenancySchema = z.object({ moveInDate: ymd.optional(), expectedMoveOut: ymd.optional(), agreementStart: ymd.optional(), agreementEnd: ymd.optional(),
  monthlyRent: z.number().positive().max(10_000_000), deposit: z.number().min(0).max(100_000_000).optional() })
  .refine(t => !t.expectedMoveOut || !t.moveInDate || t.expectedMoveOut >= t.moveInDate, { path: ["expectedMoveOut"], message: "Move-out cannot be before move-in" })
  .refine(t => !t.agreementStart || !t.agreementEnd || t.agreementEnd > t.agreementStart, { path: ["agreementEnd"], message: "Agreement must end after it starts" });

export type TCode = "OPEN_TENANCY_EXISTS" | "MOVE_IN_OVERLAPS_HISTORY" | "BAD_TRANSITION" | "DATE_BEFORE_MOVE_IN";
export class TenancyError extends Error { constructor(public code: TCode) { super(code); } }
export interface TenancyLite { status: "ACTIVE" | "NOTICE_GIVEN" | "ENDED"; moveInDate: string | null; expectedMoveOut: string | null; actualMoveOut: string | null }

/** A new tenant never overwrites an old one: the previous tenancy must be ended first and dates cannot overlap history. */
export function planNewTenancy(moveIn: string, existing: Pick<TenancyLite, "status" | "actualMoveOut">[]) {
  if (existing.some(t => t.status !== "ENDED")) throw new TenancyError("OPEN_TENANCY_EXISTS");
  const last = existing.map(t => t.actualMoveOut).filter((d): d is string => !!d).sort().at(-1);
  if (last && moveIn < last) throw new TenancyError("MOVE_IN_OVERLAPS_HISTORY");
}
export function giveNotice<T extends TenancyLite>(t: T, expectedMoveOut: string): T {
  if (t.status === "ENDED") throw new TenancyError("BAD_TRANSITION");
  if (t.moveInDate && expectedMoveOut < t.moveInDate) throw new TenancyError("DATE_BEFORE_MOVE_IN");
  return { ...t, status: "NOTICE_GIVEN", expectedMoveOut };
}
export function cancelNotice<T extends TenancyLite>(t: T): T {
  if (t.status !== "NOTICE_GIVEN") throw new TenancyError("BAD_TRANSITION");
  return { ...t, status: "ACTIVE", expectedMoveOut: null };
}
/** Only the broker confirming the real move-out ends a tenancy; reaching the expected date does nothing by itself. */
export function endTenancy<T extends TenancyLite>(t: T, actualMoveOut: string): T {
  if (t.status === "ENDED") throw new TenancyError("BAD_TRANSITION");
  if (t.moveInDate && actualMoveOut < t.moveInDate) throw new TenancyError("DATE_BEFORE_MOVE_IN");
  return { ...t, status: "ENDED", actualMoveOut };
}
export type OwnerLite = { id: string; fullName: string; mobile: string; altMobile?: string | null };
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean));
/** EXACT = same mobile (primary or alternate): reuse that owner. POSSIBLE = very similar name: ask the broker. */
export function findOwnerMatches(input: { fullName: string; mobile: string }, owners: OwnerLite[]) {
  const m = normalizeIndianMobile(input.mobile);
  const exact = (m && owners.find(o => o.mobile === m || o.altMobile === m)) || null;
  const a = tokens(input.fullName);
  const possible = owners.filter(o => {
    if (o === exact) return false;
    const b = tokens(o.fullName), inter = [...a].filter(x => b.has(x)).length, uni = new Set([...a, ...b]).size;
    return uni > 0 && inter / uni >= 0.67;
  });
  return { exact, possible };
}
