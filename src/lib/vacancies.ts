import { futureListingDate, type PropertyRow } from "./search";
import { daysUntil, vacancyBucket, type Bucket } from "./vacancy";
export interface VacancyRow { tenancyId: string; propertyId: string; label: string; status: "ACTIVE" | "NOTICE_GIVEN" | "ENDED"; expectedMoveOut: string | null }
export type VacancyItem<T> = T & { daysLeft: number; bucket: Bucket };
const open = <T extends VacancyRow>(rows: T[]) => rows.filter(r => r.status !== "ENDED" && r.expectedMoveOut);
const enrich = <T extends VacancyRow>(r: T, now: Date): VacancyItem<T> => ({ ...r, daysLeft: daysUntil(r.expectedMoveOut!, now), bucket: vacancyBucket(r.expectedMoveOut!, now) });
const byDate = (a: VacancyRow, b: VacancyRow) => a.expectedMoveOut!.localeCompare(b.expectedMoveOut!);
/** Windows are cumulative (within 15 days includes the first 7). Past-due move-outs are kept apart: the broker must confirm or update them. */
export function vacancyList<T extends VacancyRow>(rows: T[], window: 7 | 15 | 30 | "ALL", now = new Date()) {
  const items = open(rows).map(r => enrich(r, now));
  return { upcoming: items.filter(i => i.daysLeft >= 0 && (window === "ALL" || i.daysLeft <= window)).sort(byDate), overdue: items.filter(i => i.daysLeft < 0).sort(byDate) };
}
export function vacancyCounts(rows: VacancyRow[], now = new Date()) {
  const d = open(rows).map(r => daysUntil(r.expectedMoveOut!, now));
  return { within7: d.filter(x => x >= 0 && x <= 7).length, within15: d.filter(x => x >= 0 && x <= 15).length, within30: d.filter(x => x >= 0 && x <= 30).length, overdue: d.filter(x => x < 0).length };
}
export const fmtDate = (ymd: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(ymd + "T00:00:00Z"));
const THRESHOLDS = [0, 7, 15, 30];
/** Daily job: one notification per tenancy, move-out date and threshold. If the job missed days it sends only the tightest threshold (no flood). */
export function planVacancyNotifications(rows: VacancyRow[], userIds: string[], existing: Set<string>, now = new Date()) {
  const out: { userId: string; refKey: string; kind: string; message: string }[] = [];
  for (const r of open(rows)) {
    const d = daysUntil(r.expectedMoveOut!, now);
    const t = d < 0 ? "overdue" : THRESHOLDS.find(x => d <= x);
    if (t === undefined) continue;
    const refKey = `vacancy:${r.tenancyId}:${r.expectedMoveOut}:${t}`;
    const message = d < 0 ? `${r.label}: expected move-out (${fmtDate(r.expectedMoveOut!)}) has passed. Confirm or update the date.`
      : d === 0 ? `${r.label}: tenant is expected to move out today.` : `${r.label}: tenant moving out in ${d} day${d === 1 ? "" : "s"} (${fmtDate(r.expectedMoveOut!)}).`;
    for (const userId of userIds) if (!existing.has(`${userId}|${refKey}`)) out.push({ userId, refKey, kind: d < 0 ? "VACANCY_OVERDUE" : "VACANCY_APPROACHING", message });
  }
  return out;
}
/** Flats with no tenant record whose listing says "available from <future date>" also belong in Upcoming Vacancies. */
export function listingVacancyRows(props: PropertyRow[], now = new Date()): VacancyRow[] {
  return props.flatMap(p => { const d = futureListingDate(p, now);
    return d ? [{ tenancyId: `listing:${p.id}`, propertyId: p.id, label: `${p.societyName} · ${p.buildingName}${p.wingName ? "/" + p.wingName : ""} · Flat ${p.flatNumber}`, status: "NOTICE_GIVEN" as const, expectedMoveOut: d }] : []; });
}
const label = (p: PropertyRow) => `${p.societyName} · ${p.buildingName}${p.wingName ? "/" + p.wingName : ""} · Flat ${p.flatNumber}`;
/** Tenant-based vacancies (notice given or an expected move-out date) from the property rows. */
export function tenancyVacancyRows(props: PropertyRow[]): VacancyRow[] {
  return props.flatMap(p => (p.tenancy?.expectedMoveOut ? [{ tenancyId: `tenancy:${p.id}`, propertyId: p.id, label: label(p), status: p.tenancy.status, expectedMoveOut: p.tenancy.expectedMoveOut }] : []));
}
