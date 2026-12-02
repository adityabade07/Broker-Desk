import type { Pool } from "pg";
import { loadPropertyRows } from "./queries";
import { tenancyVacancyRows, listingVacancyRows, planVacancyNotifications } from "../lib/vacancies";
import { planAgreementNotifications } from "../lib/agreements";
/** Safe to run any number of times a day: notifications are unique per user + reference key. */
export async function runDailyReminders(db: Pool, now = new Date()) {
  const props = await loadPropertyRows(db), users = (await db.query("SELECT id FROM users WHERE is_active")).rows.map(r => r.id as string);
  const existing = new Set((await db.query("SELECT user_id, ref_key FROM notifications")).rows.map(r => `${r.user_id}|${r.ref_key}`));
  const ag = (await db.query(`SELECT tn.id, tn.agreement_end::text AS ae, tn.expected_move_out::text AS eo, s.name || ' · Flat ' || p.flat_number AS label FROM tenancies tn JOIN properties p ON p.id = tn.property_id JOIN societies s ON s.id = p.society_id WHERE p.archived_at IS NULL AND tn.status <> 'ENDED' AND tn.agreement_end IS NOT NULL`)).rows
    .map(r => ({ tenancyId: r.id as string, label: r.label as string, agreementEnd: r.ae as string, expectedMoveOut: r.eo as string | null }));
  const plan = [...planVacancyNotifications([...tenancyVacancyRows(props), ...listingVacancyRows(props, now)], users, existing, now), ...planAgreementNotifications(ag, users, existing, now)];
  for (const n of plan) await db.query("INSERT INTO notifications(user_id,kind,ref_key,message) VALUES($1,$2,$3,$4) ON CONFLICT (user_id, ref_key) DO NOTHING", [n.userId, n.kind, n.refKey, n.message]);
  return { created: plan.length };
}
