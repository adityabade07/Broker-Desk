import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { tx, audit } from "./quick-add";
import { parseListingForm, checkListingSave, planMoveIn, planSold, planOwnerSave, LifecycleError, type OwnerForm } from "../lib/lifecycle";
import { QuickError } from "../lib/quick-update";
import { validateSocietyMove } from "../lib/hierarchy";
import { societySchema } from "../lib/geo";
import { normalizeIndianMobile } from "../lib/phone";
import { istToday } from "../lib/vacancy";

async function lockFlat(c: PoolClient, id: string, allowArchived = false) {
  const r = (await c.query("SELECT id, archived_at FROM properties WHERE id = $1 FOR UPDATE", [id])).rows[0];
  if (!r) throw new QuickError("NOT_FOUND"); if (r.archived_at && !allowArchived) throw new LifecycleError("ARCHIVED"); return r;
}
const closeOpen = (c: PoolClient, id: string, type: "RENT" | "SALE", reason: "RENTED" | "SOLD" | "WITHDRAWN" | "OTHER") =>
  c.query("UPDATE property_listings SET status = 'CLOSED', closed_at = now(), closed_reason = $3 WHERE property_id = $1 AND type = $2 AND status <> 'CLOSED'", [id, type, reason]);

// ---- listings ----
export const applySaveListing = (db: Pool, propertyId: string, raw: Record<string, unknown>, actorId: string) => tx(db, async c => {
  await lockFlat(c, propertyId); const { listing: l, status } = parseListingForm(raw);
  const t = (await c.query("SELECT expected_move_out::text AS eo FROM tenancies WHERE property_id = $1 AND status <> 'ENDED'", [propertyId])).rows[0];
  checkListingSave(l, t ? { expectedMoveOut: t.eo } : null); const rent = l.type === "RENT";
  await c.query(`INSERT INTO property_listings(property_id,type,status,price,deposit,maintenance,available_from,is_negotiable,terms,tenant_preference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (property_id,type) WHERE status <> 'CLOSED' DO UPDATE SET status=EXCLUDED.status, price=EXCLUDED.price, deposit=EXCLUDED.deposit, maintenance=EXCLUDED.maintenance, available_from=EXCLUDED.available_from, is_negotiable=EXCLUDED.is_negotiable, terms=EXCLUDED.terms, tenant_preference=EXCLUDED.tenant_preference`,
    [propertyId, l.type, status, l.price, rent ? l.deposit ?? null : null, rent ? l.maintenance ?? null : null, l.availableFrom ?? null, l.isNegotiable, l.terms ?? null, rent ? l.tenantPreference ?? null : null]);
  await audit(c, actorId, "listing.saved", "Property", propertyId);
});
export const applyCloseListing = (db: Pool, propertyId: string, type: string, reason: string, actorId: string) => tx(db, async c => {
  if (type !== "RENT" && type !== "SALE") throw new QuickError("NOT_FOUND"); await lockFlat(c, propertyId);
  const r = await closeOpen(c, propertyId, type, reason === "OTHER" ? "OTHER" : "WITHDRAWN"); if (!r.rowCount) throw new QuickError("NOT_FOUND");
  await audit(c, actorId, "listing.closed", "Property", propertyId);
});

// ---- tenant moves in ----
export const applyMoveIn = (db: Pool, propertyId: string, raw: unknown, actorId: string, now = new Date()) => tx(db, async c => {
  await lockFlat(c, propertyId);
  const ex = (await c.query("SELECT status, actual_move_out::text AS amo FROM tenancies WHERE property_id = $1", [propertyId])).rows.map(r => ({ status: r.status, actualMoveOut: r.amo }));
  const p = planMoveIn(raw, ex, now), t = p.tenant, found = await c.query("SELECT id FROM tenants WHERE mobile = $1 AND lower(full_name) = lower($2) LIMIT 1", [t.mobile, t.fullName]);
  const tenantId = found.rows[0]?.id ?? (await c.query("INSERT INTO tenants(full_name,mobile,alt_mobile) VALUES($1,$2,$3) RETURNING id", [t.fullName, t.mobile, t.altMobile ?? null])).rows[0].id, tn = p.tenancy;
  const id = (await c.query("INSERT INTO tenancies(property_id,tenant_id,status,move_in_date,expected_move_out,agreement_start,agreement_end,monthly_rent,deposit) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
    [propertyId, tenantId, tn.status, tn.moveInDate, tn.expectedMoveOut ?? null, tn.agreementStart ?? null, tn.agreementEnd ?? null, tn.monthlyRent, tn.deposit ?? null])).rows[0].id as string;
  await closeOpen(c, propertyId, "RENT", "RENTED"); await audit(c, actorId, "tenancy.started", "Tenancy", id); return id;
});

// ---- owners ----
async function ownerIdFor(c: PoolClient, o: { ownerId?: string; fullName?: string; mobile?: string }) {
  if (o.ownerId) { if (!(await c.query("SELECT 1 FROM owners WHERE id = $1", [o.ownerId])).rowCount) throw new QuickError("OWNER_NOT_FOUND"); return o.ownerId; }
  const f = await c.query("SELECT id FROM owners WHERE mobile = $1 OR alt_mobile = $1", [o.mobile]); // same mobile = same person
  return (f.rows[0]?.id ?? (await c.query("INSERT INTO owners(full_name,mobile) VALUES($1,$2) RETURNING id", [o.fullName, o.mobile])).rows[0].id) as string;
}
const link = (c: PoolClient, propertyId: string, ownerId: string, primary: boolean, share: number | null) => c.query(
  "INSERT INTO property_owners(property_id,owner_id,is_primary,share_percent) VALUES($1,$2,$3,$4) ON CONFLICT (property_id,owner_id) DO UPDATE SET ended_on = NULL, is_primary = EXCLUDED.is_primary, share_percent = EXCLUDED.share_percent", [propertyId, ownerId, primary, share]);
export const applyMarkSold = (db: Pool, propertyId: string, raw: unknown, actorId: string, now = new Date()) => tx(db, async c => {
  await lockFlat(c, propertyId); const p = planSold(raw, now);
  await closeOpen(c, propertyId, "SALE", "SOLD"); await closeOpen(c, propertyId, "RENT", "WITHDRAWN");
  if (p.newOwner) {
    const ownerId = await ownerIdFor(c, p.newOwner);
    await c.query("UPDATE property_owners SET ended_on = $2, is_primary = false WHERE property_id = $1 AND ended_on IS NULL AND owner_id <> $3", [propertyId, p.soldOn, ownerId]); // previous owners kept as history
    await link(c, propertyId, ownerId, true, 100);
  }
  await audit(c, actorId, "property.sold", "Property", propertyId);
});
export const applySaveOwners = (db: Pool, propertyId: string, f: OwnerForm, actorId: string, now = new Date()) => tx(db, async c => {
  await lockFlat(c, propertyId);
  const cur = (await c.query("SELECT po.owner_id, o.full_name, po.share_percent::float8 AS share, po.is_primary FROM property_owners po JOIN owners o ON o.id = po.owner_id WHERE po.property_id = $1 AND po.ended_on IS NULL", [propertyId])).rows;
  let add = f.add; const m = add && !add.ownerId && add.mobile ? normalizeIndianMobile(add.mobile) : null;
  if (add && m) { const ex = (await c.query("SELECT id FROM owners WHERE mobile = $1 OR alt_mobile = $1", [m])).rows[0]; if (ex) add = { ownerId: ex.id, share: add.share }; }
  const plan = planOwnerSave(cur.map(r => ({ ownerId: r.owner_id, name: r.full_name, share: r.share, isPrimary: r.is_primary })), { ...f, add }), today = istToday(now);
  await c.query("UPDATE property_owners SET is_primary = false WHERE property_id = $1 AND ended_on IS NULL", [propertyId]);
  for (const id of plan.end) await c.query("UPDATE property_owners SET ended_on = $3 WHERE property_id = $1 AND owner_id = $2 AND ended_on IS NULL", [propertyId, id, today]);
  for (const k of plan.keep) await c.query("UPDATE property_owners SET share_percent = $3, is_primary = $4 WHERE property_id = $1 AND owner_id = $2 AND ended_on IS NULL", [propertyId, k.ownerId, k.share, k.isPrimary]);
  if (plan.add) await link(c, propertyId, await ownerIdFor(c, plan.add), plan.add.isPrimary, plan.add.share);
  await audit(c, actorId, "owners.updated", "Property", propertyId);
});

// ---- archive / restore a flat ----
export const applyArchiveFlat = (db: Pool, propertyId: string, archive: boolean, reason: string | null, actorId: string) => tx(db, async c => {
  await lockFlat(c, propertyId, true);
  if (archive) {
    if ((await c.query("SELECT 1 FROM tenancies WHERE property_id = $1 AND status <> 'ENDED'", [propertyId])).rowCount) throw new LifecycleError("HAS_TENANT");
    await c.query("UPDATE properties SET archived_at = now(), archived_reason = $2 WHERE id = $1 AND archived_at IS NULL", [propertyId, reason]);
  } else await c.query("UPDATE properties SET archived_at = NULL, archived_reason = NULL WHERE id = $1", [propertyId]); // can fail on the duplicate-flat rule: that is intended
  await audit(c, actorId, archive ? "property.archived" : "property.restored", "Property", propertyId);
});

// ---- societies, buildings, wings ----
export const societyEditSchema = societySchema.omit({ subAreaId: true });
export async function updateSociety(db: Pool, id: string, raw: unknown, actorId: string) {
  const d = societyEditSchema.parse(raw);
  await tx(db, async c => {
    const r = await c.query("UPDATE societies SET name=$2, address=$3, pincode=$4, maps_url=$5, contact_number=$6, manager_name=$7, manager_contact=$8, notes=$9 WHERE id=$1 AND archived_at IS NULL", [id, d.name, d.address, d.pincode, d.mapsUrl ?? null, d.contactNumber ?? null, d.managerName ?? null, d.managerContact ?? null, d.notes ?? null]);
    if (!r.rowCount) throw new QuickError("NOT_FOUND"); await audit(c, actorId, "society.updated", "Society", id);
  });
}
const nameSchema = z.object({ name: z.string().trim().min(1, "Enter a name").max(60), floors: z.number().int().min(1).max(200).optional() });
export async function renameBuilding(db: Pool, id: string, raw: unknown, actorId: string) {
  const d = nameSchema.parse(raw); await tx(db, async c => { const r = await c.query("UPDATE buildings SET name=$2, floors=$3 WHERE id=$1", [id, d.name, d.floors ?? null]); if (!r.rowCount) throw new QuickError("NOT_FOUND"); await audit(c, actorId, "building.updated", "Building", id); });
}
export async function renameWing(db: Pool, id: string, raw: unknown, actorId: string) {
  const d = nameSchema.parse(raw); await tx(db, async c => { const r = await c.query("UPDATE wings SET name=$2, floors=$3 WHERE id=$1", [id, d.name, d.floors ?? null]); if (!r.rowCount) throw new QuickError("NOT_FOUND"); await audit(c, actorId, "wing.updated", "Wing", id); });
}
/** Flats stay with the society (they reference it, not the sub-area), so nothing else changes. */
export const moveSociety = (db: Pool, id: string, targetSubAreaId: string, confirmed: boolean, actorId: string) => tx(db, async c => {
  const s = (await c.query("SELECT name, sub_area_id FROM societies WHERE id = $1 FOR UPDATE", [id])).rows[0]; if (!s) throw new QuickError("NOT_FOUND");
  if (!(await c.query("SELECT 1 FROM sub_areas WHERE id = $1", [targetSubAreaId])).rowCount) throw new QuickError("NOT_FOUND");
  const names = (await c.query("SELECT name FROM societies WHERE sub_area_id = $1 AND archived_at IS NULL", [targetSubAreaId])).rows.map(r => r.name as string);
  validateSocietyMove({ society: { name: s.name, subAreaId: s.sub_area_id }, targetSubAreaId, targetSocietyNames: names, confirmed });
  await c.query("UPDATE societies SET sub_area_id = $2 WHERE id = $1", [id, targetSubAreaId]); await audit(c, actorId, "society.moved", "Society", id);
});
export const archiveSociety = (db: Pool, id: string, actorId: string) => tx(db, async c => {
  const n = (await c.query("SELECT count(*)::int AS n FROM properties WHERE society_id = $1 AND archived_at IS NULL", [id])).rows[0].n;
  if (n > 0) throw new LifecycleError("BLOCKED", [`This society still has ${n} flat${n === 1 ? "" : "s"}. Archive or move them first.`]);
  const r = await c.query("UPDATE societies SET archived_at = now() WHERE id = $1 AND archived_at IS NULL", [id]); if (!r.rowCount) throw new QuickError("NOT_FOUND"); await audit(c, actorId, "society.archived", "Society", id);
});
