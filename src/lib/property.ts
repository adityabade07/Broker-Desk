import { z } from "zod";
export const BHK = ["1RK", "1BHK", "1.5BHK", "2BHK", "2.5BHK", "3BHK", "4BHK", "5BHK", "PENTHOUSE", "OTHER"] as const;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(s => !Number.isNaN(Date.parse(s)), "Invalid date");
export const propertySchema = z.object({
  flatNumber: z.string().trim().min(1).max(20), floor: z.number().int().min(0).max(150), bhk: z.enum(BHK),
  carpetSqft: z.number().int().positive().max(100000).optional(), builtUpSqft: z.number().int().positive().max(100000).optional(),
  furnishing: z.enum(["UNFURNISHED", "SEMI_FURNISHED", "FULLY_FURNISHED"]).optional(), parking: z.string().trim().max(100).optional(),
  amenities: z.array(z.string().trim().min(1).max(50)).max(40).default([]), brokerNotes: z.string().max(5000).optional(),
}).refine(p => !p.carpetSqft || !p.builtUpSqft || p.builtUpSqft >= p.carpetSqft, { path: ["builtUpSqft"], message: "Built-up area cannot be smaller than carpet area" });

const money = (max: number) => z.number().positive().max(max);
export const listingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("RENT"), price: money(10_000_000), deposit: z.number().min(0).max(100_000_000).optional(), maintenance: z.number().min(0).max(1_000_000).optional(),
    availableFrom: ymd.optional(), isNegotiable: z.boolean().default(true), terms: z.string().max(2000).optional(), tenantPreference: z.string().max(500).optional() }).strict(),
  z.object({ type: z.literal("SALE"), price: money(10_000_000_000), availableFrom: ymd.optional(), isNegotiable: z.boolean().default(true), terms: z.string().max(2000).optional() }).strict(),
]);
export type ListingInput = z.infer<typeof listingSchema>;
export type LCode = "DUPLICATE_LISTING" | "AVAILABLE_FROM_REQUIRED" | "BEFORE_MOVE_OUT";
export class ListingError extends Error { constructor(public code: LCode) { super(code); } }
/** A flat can have one open RENT and one open SALE listing; a rent listing on an occupied flat needs a date on/after move-out. */
export function checkNewListing(l: ListingInput, ctx: { openTypes: ("RENT" | "SALE")[]; tenancy?: { expectedMoveOut: string | null } | null }) {
  if (ctx.openTypes.includes(l.type)) throw new ListingError("DUPLICATE_LISTING");
  if (l.type === "RENT" && ctx.tenancy) {
    if (!l.availableFrom) throw new ListingError("AVAILABLE_FROM_REQUIRED");
    if (ctx.tenancy.expectedMoveOut && l.availableFrom < ctx.tenancy.expectedMoveOut) throw new ListingError("BEFORE_MOVE_OUT");
  }
}
export function validateOwners(o: { ownerId: string; sharePercent?: number; isPrimary: boolean }[]) {
  const errs: string[] = [];
  if (!o.length) errs.push("At least one owner is required");
  if (new Set(o.map(x => x.ownerId)).size !== o.length) errs.push("The same owner is listed twice");
  if (o.length && o.filter(x => x.isPrimary).length !== 1) errs.push("Exactly one owner must be primary");
  const sh = o.filter(x => x.sharePercent !== undefined);
  if (sh.length && (sh.length !== o.length || Math.abs(sh.reduce((s, x) => s + x.sharePercent!, 0) - 100) > 0.01)) errs.push("Ownership shares must be given for every owner and total 100%");
  return errs;
}
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const formatINR = (n: number) => inr.format(n);
export const formatINRCompact = (n: number) => n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(2)} L` : formatINR(n);
export const propertyCode = (seq: number) => `PR-${String(seq).padStart(6, "0")}`;
