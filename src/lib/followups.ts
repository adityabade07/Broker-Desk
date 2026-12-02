import { z } from "zod";
import { istToday } from "./vacancy";
export const PURPOSES = ["OWNER_FOLLOWUP", "TENANT_FOLLOWUP", "AVAILABILITY_VERIFICATION", "RENT_NEGOTIATION", "SALE_NEGOTIATION", "PROPERTY_VISIT", "AGREEMENT_RENEWAL"] as const;
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export const followUpSchema = z.object({ purpose: z.enum(PURPOSES), dueAt: z.coerce.date(), priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  notes: z.string().max(2000).optional(), propertyId: z.string().optional(), ownerId: z.string().optional(), tenantId: z.string().optional(), assigneeId: z.string().min(1) })
  .refine(f => f.propertyId || f.ownerId || f.tenantId, { message: "Link the follow-up to a property, owner or tenant" });
const rank: Record<Priority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
type FU = { status: string; dueAt: Date; priority: Priority };
/** overdue = due time already passed; today = later today (IST); upcoming = after today. Completed/cancelled are excluded. */
export function classifyFollowUps<T extends FU>(items: T[], now = new Date()) {
  const pending = items.filter(i => i.status === "PENDING");
  const overdue = pending.filter(i => i.dueAt < now).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  const rest = pending.filter(i => i.dueAt >= now), today = istToday(now);
  const byPrio = (a: T, b: T) => rank[a.priority] - rank[b.priority] || a.dueAt.getTime() - b.dueAt.getTime();
  return { overdue, today: rest.filter(i => istToday(i.dueAt) === today).sort(byPrio), upcoming: rest.filter(i => istToday(i.dueAt) !== today).sort(byPrio) };
}
export function transitionFollowUp(from: string, to: "COMPLETED" | "CANCELLED") {
  if (from !== "PENDING") throw new Error("BAD_TRANSITION");
  return to;
}
export function addDays(ymd: string, n: number) { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** Suggest the renewal reminder 45 days before agreement expiry, but never earlier than today. */
export const suggestRenewalDate = (agreementEnd: string, now = new Date(), leadDays = 45) => { const d = addDays(agreementEnd, -leadDays), t = istToday(now); return d < t ? t : d; };
export const isDuplicatePending = (existing: { purpose: string; status: string; propertyId?: string | null; ownerId?: string | null; tenantId?: string | null }[],
  n: { purpose: string; propertyId?: string; ownerId?: string; tenantId?: string }) =>
  existing.some(e => e.status === "PENDING" && e.purpose === n.purpose && (e.propertyId ?? null) === (n.propertyId ?? null) && (e.ownerId ?? null) === (n.ownerId ?? null) && (e.tenantId ?? null) === (n.tenantId ?? null));
export const templates = {
  ownerVacancyCheck: (v: { owner: string; broker: string; flat: string; society: string; date: string }) => `Hello ${v.owner}, this is ${v.broker}. Is flat ${v.flat} at ${v.society} still expected to be vacant from ${v.date}? Please confirm.`,
  tenantMoveOutCheck: (v: { tenant: string; broker: string; flat: string; society: string; date: string }) => `Hello ${v.tenant}, this is ${v.broker}. Could you confirm your move-out date from flat ${v.flat}, ${v.society} (currently ${v.date})?`,
  availabilityCheck: (v: { owner: string; broker: string; flat: string; society: string }) => `Hello ${v.owner}, this is ${v.broker}. Is flat ${v.flat} at ${v.society} still available? Please let me know if the rent or price has changed.`,
};
