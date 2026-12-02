import { daysUntil } from "./vacancy";
import { fmtDate } from "./vacancies";
export interface AgreementRow { tenancyId: string; label: string; agreementEnd: string; expectedMoveOut: string | null }
const THRESHOLDS = [0, 7, 15, 30, 45];
/** Renewal reminders: skipped when the tenant is already leaving on or before the agreement end. Same one-per-threshold, tightest-only rule as vacancies. */
export function planAgreementNotifications(rows: AgreementRow[], userIds: string[], existing: Set<string>, now = new Date()) {
  const out: { userId: string; refKey: string; kind: string; message: string }[] = [];
  for (const r of rows) {
    if (r.expectedMoveOut && r.expectedMoveOut <= r.agreementEnd) continue;
    const d = daysUntil(r.agreementEnd, now), t = d < 0 ? "expired" : THRESHOLDS.find(x => d <= x); if (t === undefined) continue;
    const refKey = `agreement:${r.tenancyId}:${r.agreementEnd}:${t}`;
    const message = d < 0 ? `${r.label}: rental agreement ended on ${fmtDate(r.agreementEnd)}. Renew or record the move-out.` : `${r.label}: rental agreement ends in ${d} day${d === 1 ? "" : "s"} (${fmtDate(r.agreementEnd)}). Time to discuss renewal.`;
    for (const userId of userIds) if (!existing.has(`${userId}|${refKey}`)) out.push({ userId, refKey, kind: "AGREEMENT_EXPIRING", message });
  }
  return out;
}
