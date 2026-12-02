/** Calendar-day maths in Asia/Kolkata. Dates are `date` columns (no time), compared as YYYY-MM-DD. */
const IST = "Asia/Kolkata";
export const istToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(now); // YYYY-MM-DD
export function daysUntil(dateYmd: string, now = new Date()): number {
  const a = Date.parse(istToday(now) + "T00:00:00Z"), b = Date.parse(dateYmd + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}
export type Bucket = "OVERDUE" | "WITHIN_7" | "WITHIN_15" | "WITHIN_30" | "LATER";
export function vacancyBucket(expectedMoveOut: string, now = new Date()): Bucket {
  const d = daysUntil(expectedMoveOut, now);
  return d < 0 ? "OVERDUE" : d <= 7 ? "WITHIN_7" : d <= 15 ? "WITHIN_15" : d <= 30 ? "WITHIN_30" : "LATER";
}
export type ListingLite = { type: "RENT" | "SALE"; status: string; availableFrom?: string | null };
export type DerivedStatus = "NOT_AVAILABLE" | "OCCUPIED" | "VACATING_SOON" | "UNDER_NEGOTIATION"
  | "TEMPORARILY_UNAVAILABLE" | "AVAILABLE_RENT_AND_SALE" | "AVAILABLE_RENT" | "AVAILABLE_SALE" | "VACANT";
/** Status is derived, never stored. A flat is never auto-listed when a move-out date arrives. */
export function deriveStatus(p: { isNotAvailable: boolean; listings: ListingLite[];
  tenancy?: { status: "ACTIVE" | "NOTICE_GIVEN"; expectedMoveOut: string | null } | null }, today?: string): DerivedStatus {
  if (p.isNotAvailable) return "NOT_AVAILABLE";
  const open = p.listings.filter(l => l.status !== "CLOSED");
  if (open.some(l => l.status === "UNDER_NEGOTIATION")) return "UNDER_NEGOTIATION";
  if (p.tenancy) return p.tenancy.status === "NOTICE_GIVEN" || p.tenancy.expectedMoveOut ? "VACATING_SOON" : "OCCUPIED";
  if (open.length && open.every(l => l.status === "TEMPORARILY_UNAVAILABLE")) return "TEMPORARILY_UNAVAILABLE";
  const av = open.filter(l => l.status === "AVAILABLE" && (!today || !l.availableFrom || l.availableFrom <= today)); // future-dated listings are not available yet
  const rent = av.some(l => l.type === "RENT"), sale = av.some(l => l.type === "SALE");
  return rent && sale ? "AVAILABLE_RENT_AND_SALE" : rent ? "AVAILABLE_RENT" : sale ? "AVAILABLE_SALE" : "VACANT";
}
