import type { Pool, PoolClient } from "pg";
import { planMarkVacated, planChangeVacantDate, QuickError, type QuickPlan, type RelistInput } from "../lib/quick-update";
import type { ListingInput } from "../lib/property";
import { istToday } from "../lib/vacancy";
export async function tx<T>(db: Pool, fn: (c: PoolClient) => Promise<T>) {
  const c = await db.connect();
  try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}
export const audit = (c: PoolClient, actor: string, action: string, entity: string, entityId: string) => c.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)", [actor, action, entity, entityId]);
const upsertListing = (c: PoolClient, propertyId: string, l: ListingInput) => c.query(
  `INSERT INTO property_listings(property_id,type,price,deposit,maintenance,available_from) VALUES($1,$2,$3,$4,$5,$6)
   ON CONFLICT (property_id,type) WHERE status <> 'CLOSED' DO UPDATE SET price=EXCLUDED.price, deposit=EXCLUDED.deposit, maintenance=EXCLUDED.maintenance, available_from=EXCLUDED.available_from, status='AVAILABLE'`,
  [propertyId, l.type, l.price, l.type === "RENT" ? l.deposit ?? null : null, l.type === "RENT" ? l.maintenance ?? null : null, l.availableFrom ?? null]);
export const isDuplicateFlat = (e: any) => e?.code === "23505" && e?.constraint === "property_unique_flat";
/** Creates the flat, its owner link, tenant/tenancy and listings in ONE transaction: a failure (e.g. duplicate flat) leaves nothing behind. */
export const applyQuickAdd = (db: Pool, plan: QuickPlan, ctx: { societyId: string; buildingId: string; wingId: string | null; actorId: string }) => tx(db, async c => {
  let ownerId: string;
  if ("ownerId" in plan.owner) { const r = await c.query("SELECT id FROM owners WHERE id=$1", [plan.owner.ownerId]); if (!r.rows[0]) throw new QuickError("OWNER_NOT_FOUND"); ownerId = r.rows[0].id; }
  else { const r = await c.query("SELECT id FROM owners WHERE mobile=$1 OR alt_mobile=$1", [plan.owner.mobile]); // same mobile = same owner, never a duplicate record
    ownerId = r.rows[0]?.id ?? (await c.query("INSERT INTO owners(full_name,mobile) VALUES($1,$2) RETURNING id", [plan.owner.fullName, plan.owner.mobile])).rows[0].id; }
  const p = plan.property;
  const pr = (await c.query("INSERT INTO properties(society_id,building_id,wing_id,flat_number,floor,bhk,carpet_sqft,built_up_sqft,furnishing,parking,amenities,broker_notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, code",
    [ctx.societyId, ctx.buildingId, ctx.wingId, p.flatNumber, p.floor, p.bhk, p.carpetSqft ?? null, p.builtUpSqft ?? null, p.furnishing ?? null, p.parking ?? null, p.amenities, p.brokerNotes ?? null])).rows[0];
  await c.query("INSERT INTO property_owners(property_id,owner_id,is_primary,share_percent) VALUES($1,$2,true,100)", [pr.id, ownerId]);
  if (plan.tenancy) {
    const t = plan.tenancy.tenant, ex = await c.query("SELECT id FROM tenants WHERE mobile=$1 AND lower(full_name)=lower($2) LIMIT 1", [t.mobile, t.fullName]);
    const tenantId = ex.rows[0]?.id ?? (await c.query("INSERT INTO tenants(full_name,mobile,alt_mobile) VALUES($1,$2,$3) RETURNING id", [t.fullName, t.mobile, t.altMobile ?? null])).rows[0].id;
    await c.query("INSERT INTO tenancies(property_id,tenant_id,status,move_in_date,expected_move_out,monthly_rent,deposit) VALUES($1,$2,$3,$4,$5,$6,$7)", [pr.id, tenantId, plan.tenancy.status, plan.tenancy.moveInDate, plan.tenancy.expectedMoveOut, plan.tenancy.monthlyRent, plan.tenancy.deposit ?? null]);
  }
  for (const l of plan.listings) await upsertListing(c, pr.id, l);
  await audit(c, ctx.actorId, "property.created", "Property", pr.id);
  return { propertyId: pr.id as string, code: pr.code as string };
});
export const applyMarkVacated = (db: Pool, tenancyId: string, actualMoveOut: string, relist: RelistInput | undefined, actorId: string, now = new Date()) => tx(db, async c => {
  const r = (await c.query("SELECT tn.property_id, tn.status, tn.move_in_date::text AS mi, tn.expected_move_out::text AS eo FROM tenancies tn JOIN properties p ON p.id = tn.property_id WHERE tn.id=$1 AND p.archived_at IS NULL FOR UPDATE OF tn", [tenancyId])).rows[0];
  if (!r) throw new QuickError("NOT_FOUND");
  const plan = planMarkVacated({ status: r.status, moveInDate: r.mi, expectedMoveOut: r.eo, actualMoveOut: null }, actualMoveOut, relist, now);
  await c.query("UPDATE tenancies SET status='ENDED', actual_move_out=$2 WHERE id=$1", [tenancyId, actualMoveOut]);
  // anything still waiting for a later date is available now that the tenant has really left
  await c.query("UPDATE property_listings SET available_from=NULL WHERE property_id=$1 AND status='AVAILABLE' AND available_from > $2", [r.property_id, istToday(now)]);
  for (const l of plan.listings) await upsertListing(c, r.property_id, l);
  await audit(c, actorId, "tenancy.ended", "Tenancy", tenancyId);
});
export const applyChangeVacantDate = (db: Pool, propertyId: string, newDate: string, actorId: string, now = new Date()) => tx(db, async c => {
  const pr = (await c.query("SELECT archived_at FROM properties WHERE id=$1 FOR UPDATE", [propertyId])).rows[0];
  if (!pr || pr.archived_at) throw new QuickError("NOT_FOUND");
  const t = (await c.query("SELECT id, status, move_in_date::text AS mi, expected_move_out::text AS eo FROM tenancies WHERE property_id=$1 AND status<>'ENDED' FOR UPDATE", [propertyId])).rows[0];
  const ls = (await c.query("SELECT type, status, available_from::text AS af FROM property_listings WHERE property_id=$1 AND status<>'CLOSED' FOR UPDATE", [propertyId])).rows;
  const plan = planChangeVacantDate({ tenancy: t ? { status: t.status, moveInDate: t.mi, expectedMoveOut: t.eo, actualMoveOut: null } : null, listings: ls.map(l => ({ type: l.type, status: l.status, availableFrom: l.af })), newDate }, now);
  if (plan.tenancy) await c.query("UPDATE tenancies SET status='NOTICE_GIVEN', expected_move_out=$2 WHERE id=$1", [t.id, newDate]);
  for (const l of plan.listingChanges) await c.query("UPDATE property_listings SET available_from=$3 WHERE property_id=$1 AND type=$2 AND status<>'CLOSED'", [propertyId, l.type, l.availableFrom]);
  await audit(c, actorId, "vacancy.date_changed", "Property", propertyId);
});
