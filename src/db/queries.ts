import type { Pool } from "pg";
import type { PropertyRow } from "@/lib/search";
const BASE = `SELECT p.id, p.code, a.name AS area, sa.name AS sub_area, s.name AS society, s.address AS society_address, s.pincode, s.maps_url, b.name AS building, w.name AS wing, p.flat_number, p.floor, p.bhk, p.carpet_sqft, p.built_up_sqft, p.furnishing, p.parking, p.amenities, p.is_not_available, p.created_at,
 COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.full_name, 'mobile', o.mobile) ORDER BY po.is_primary DESC) FROM property_owners po JOIN owners o ON o.id = po.owner_id WHERE po.property_id = p.id AND po.ended_on IS NULL), '[]') AS owners,
 (SELECT json_build_object('tenantName', t.full_name, 'tenantMobile', t.mobile, 'status', tn.status, 'expectedMoveOut', tn.expected_move_out::text) FROM tenancies tn JOIN tenants t ON t.id = tn.tenant_id WHERE tn.property_id = p.id AND tn.status <> 'ENDED') AS tenancy,
 COALESCE((SELECT json_agg(json_build_object('type', l.type, 'status', l.status, 'price', l.price::float8, 'availableFrom', l.available_from::text, 'deposit', l.deposit::float8, 'maintenance', l.maintenance::float8, 'isNegotiable', l.is_negotiable, 'terms', l.terms, 'tenantPreference', l.tenant_preference)) FROM property_listings l WHERE l.property_id = p.id AND l.status <> 'CLOSED'), '[]') AS listings
 FROM properties p JOIN societies s ON s.id = p.society_id JOIN sub_areas sa ON sa.id = s.sub_area_id JOIN areas a ON a.id = sa.area_id JOIN buildings b ON b.id = p.building_id LEFT JOIN wings w ON w.id = p.wing_id
 WHERE p.archived_at IS NULL`;
const toRow = (r: any): PropertyRow => ({ id: r.id, code: r.code, areaName: r.area, subAreaName: r.sub_area, societyName: r.society, societyAddress: r.society_address, pincode: r.pincode, mapsUrl: r.maps_url, buildingName: r.building, wingName: r.wing, flatNumber: r.flat_number, floor: r.floor, bhk: r.bhk,
  carpetSqft: r.carpet_sqft, builtUpSqft: r.built_up_sqft, furnishing: r.furnishing, parking: r.parking, amenities: r.amenities ?? [], isNotAvailable: r.is_not_available, createdAt: r.created_at, owners: r.owners, tenancy: r.tenancy, listings: r.listings });
export async function loadPropertyRows(db: Pool, id?: string): Promise<PropertyRow[]> {
  return (await db.query(id ? `${BASE} AND p.id = $1` : `${BASE} ORDER BY p.created_at DESC`, id ? [id] : [])).rows.map(toRow);
}
export async function loadCounts(db: Pool) {
  const r = (await db.query(`SELECT (SELECT count(*) FROM areas WHERE archived_at IS NULL)::int AS areas, (SELECT count(*) FROM sub_areas)::int AS "subAreas", (SELECT count(*) FROM societies WHERE archived_at IS NULL)::int AS societies, (SELECT count(*) FROM buildings)::int AS buildings`)).rows[0];
  return r as { areas: number; subAreas: number; societies: number; buildings: number };
}
export interface HSociety { id: string; name: string; subArea: string; area: string; buildings: { id: string; name: string; wings: { id: string; name: string }[] }[] }
export async function loadHierarchy(db: Pool): Promise<HSociety[]> {
  return (await db.query(`SELECT s.id, s.name, sa.name AS "subArea", a.name AS area,
    COALESCE((SELECT json_agg(json_build_object('id', b.id, 'name', b.name, 'wings', COALESCE((SELECT json_agg(json_build_object('id', w.id, 'name', w.name) ORDER BY w.name) FROM wings w WHERE w.building_id = b.id), '[]')) ORDER BY b.name) FROM buildings b WHERE b.society_id = s.id), '[]') AS buildings
    FROM societies s JOIN sub_areas sa ON sa.id = s.sub_area_id JOIN areas a ON a.id = sa.area_id WHERE s.archived_at IS NULL ORDER BY sa.name, s.name`)).rows;
}
export const loadSubAreas = async (db: Pool) => (await db.query("SELECT sa.id, sa.name, a.name AS area FROM sub_areas sa JOIN areas a ON a.id = sa.area_id ORDER BY a.name, sa.name")).rows as { id: string; name: string; area: string }[];
export async function loadFlatExtras(db: Pool, id: string) {
  const p = (await db.query("SELECT carpet_sqft, built_up_sqft, parking, amenities, broker_notes, last_verified_at, flat_number, floor, bhk, furnishing, is_not_available FROM properties WHERE id = $1", [id])).rows[0];
  const t = (await db.query(`SELECT tn.move_in_date::text AS move_in, tn.expected_move_out::text AS move_out, tn.monthly_rent::float8 AS rent, tn.deposit::float8 AS deposit, tn.agreement_start::text AS agreement_start, tn.agreement_end::text AS agreement_end,
    t.full_name, t.mobile, t.alt_mobile, t.email, t.emergency_contact, t.notes AS tenant_notes FROM tenancies tn JOIN tenants t ON t.id = tn.tenant_id WHERE tn.property_id = $1 AND tn.status <> 'ENDED'`, [id])).rows[0];
  const history = (await db.query("SELECT t.full_name AS name, tn.move_in_date::text AS move_in, tn.actual_move_out::text AS move_out FROM tenancies tn JOIN tenants t ON t.id = tn.tenant_id WHERE tn.property_id = $1 AND tn.status = 'ENDED' ORDER BY tn.actual_move_out DESC", [id])).rows;
  return { property: p, tenancy: t ?? null, history };
}
export const loadAreas = async (db: Pool) => (await db.query("SELECT id, name FROM areas WHERE archived_at IS NULL ORDER BY name")).rows as { id: string; name: string }[];
export const loadUsers = async (db: Pool) => (await db.query("SELECT id, name, email, role, is_active FROM users ORDER BY is_active DESC, name")).rows as { id: string; name: string; email: string; role: string; is_active: boolean }[];
export const loadNotifications = async (db: Pool, userId: string) => (await db.query("SELECT id, kind, message, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 60", [userId])).rows as { id: string; kind: string; message: string; read_at: Date | null; created_at: Date }[];
export const countUnread = async (db: Pool, userId: string) => (await db.query("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL", [userId])).rows[0].n as number;
export interface FollowUpRow { id: string; purpose: string; dueAt: Date; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; status: string; notes: string | null; propertyId: string | null; ownerId: string | null; label: string; assignee: string }
export async function loadFollowUps(db: Pool, o: { assigneeId?: string; ownerId?: string; propertyId?: string } = {}): Promise<FollowUpRow[]> {
  const w = ["f.status = 'PENDING'"], p: string[] = [];
  for (const [col, v] of [["f.assignee_id", o.assigneeId], ["f.owner_id", o.ownerId], ["f.property_id", o.propertyId]] as const) if (v) { p.push(v); w.push(`${col} = $${p.length}`); }
  return (await db.query(`SELECT f.id, f.purpose, f.due_at, f.priority, f.status, f.notes, f.property_id, f.owner_id, u.name AS assignee,
    COALESCE(NULLIF(concat_ws(' – ', CASE WHEN pr.id IS NOT NULL THEN s.name || ' · Flat ' || pr.flat_number END, o.full_name, tn.full_name), ''), 'General') AS label
    FROM follow_ups f JOIN users u ON u.id = f.assignee_id LEFT JOIN properties pr ON pr.id = f.property_id LEFT JOIN societies s ON s.id = pr.society_id LEFT JOIN owners o ON o.id = f.owner_id LEFT JOIN tenants tn ON tn.id = f.tenant_id
    WHERE ${w.join(" AND ")} ORDER BY f.due_at`, p)).rows.map(r => ({ id: r.id, purpose: r.purpose, dueAt: r.due_at, priority: r.priority, status: r.status, notes: r.notes, propertyId: r.property_id, ownerId: r.owner_id, label: r.label, assignee: r.assignee }));
}
export async function loadOwners(db: Pool, q?: string) {
  const esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");
  const name = q?.trim() ? `%${esc(q.trim())}%` : null, digits = q?.replace(/\D/g, ""), mob = digits && digits.length >= 2 ? `%${esc(digits)}%` : null;
  return (await db.query(`SELECT o.id, o.full_name AS name, o.mobile, (SELECT count(*) FROM property_owners po JOIN properties pp ON pp.id = po.property_id WHERE po.owner_id = o.id AND po.ended_on IS NULL AND pp.archived_at IS NULL)::int AS flats FROM owners o
    WHERE ($1::text IS NULL AND $2::text IS NULL) OR o.full_name ILIKE $1 ESCAPE '\\' OR o.mobile LIKE $2 ESCAPE '\\' OR o.alt_mobile LIKE $2 ESCAPE '\\' OR o.whatsapp LIKE $2 ESCAPE '\\' ORDER BY o.full_name LIMIT 100`, [name, mob])).rows as { id: string; name: string; mobile: string; flats: number }[];
}
export async function loadOwner(db: Pool, id: string) {
  const o = (await db.query("SELECT id, full_name, mobile, alt_mobile, whatsapp, email, address, preferred_contact, notes FROM owners WHERE id = $1", [id])).rows[0]; if (!o) return null;
  const ids = (await db.query("SELECT property_id FROM property_owners WHERE owner_id = $1 AND ended_on IS NULL", [id])).rows.map(r => r.property_id as string);
  const previousIds = (await db.query("SELECT property_id FROM property_owners WHERE owner_id = $1 AND ended_on IS NOT NULL", [id])).rows.map(r => r.property_id as string);
  const history = (await db.query("SELECT c.channel, c.note, c.created_at, u.name AS by FROM contact_logs c JOIN users u ON u.id = c.user_id WHERE c.owner_id = $1 ORDER BY c.created_at DESC LIMIT 20", [id])).rows;
  return { owner: o, propertyIds: ids, previousIds, history };
}
export async function loadTenants(db: Pool) {
  return (await db.query(`SELECT t.full_name AS name, t.mobile, tn.status, tn.move_in_date::text AS move_in, tn.expected_move_out::text AS move_out, tn.agreement_end::text AS agreement_end, tn.monthly_rent::float8 AS rent, p.id AS property_id,
    s.name || ' · ' || b.name || COALESCE(' / ' || w.name, '') || ' · Flat ' || p.flat_number AS label
    FROM tenancies tn JOIN tenants t ON t.id = tn.tenant_id JOIN properties p ON p.id = tn.property_id JOIN societies s ON s.id = p.society_id JOIN buildings b ON b.id = p.building_id LEFT JOIN wings w ON w.id = p.wing_id
    WHERE p.archived_at IS NULL AND tn.status <> 'ENDED' ORDER BY tn.agreement_end NULLS LAST, label`)).rows as { name: string; mobile: string; status: string; move_in: string | null; move_out: string | null; agreement_end: string | null; rent: number; property_id: string; label: string }[];
}
export const loadActivity = async (db: Pool, prefix: string) => (await db.query(`SELECT a.action, a.entity, a.entity_id, a.created_at, a.ip, u.name AS who FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id
  WHERE $1::text IS NULL OR a.action LIKE $1 || '%' ESCAPE '\\' ORDER BY a.created_at DESC LIMIT 200`, [prefix ? prefix.replace(/[\\%_]/g, "\\$&") : null])).rows as { action: string; entity: string; entity_id: string; created_at: Date; ip: string | null; who: string | null }[];
export const loadListings = async (db: Pool, id: string) => (await db.query(`SELECT type, status, price::float8 AS price, deposit::float8 AS deposit, maintenance::float8 AS maintenance, available_from::text AS available_from, is_negotiable, terms, tenant_preference, closed_reason, closed_at
  FROM property_listings WHERE property_id = $1 ORDER BY (status = 'CLOSED'), type, created_at DESC`, [id])).rows as { type: "RENT" | "SALE"; status: string; price: number; deposit: number | null; maintenance: number | null; available_from: string | null; is_negotiable: boolean; terms: string | null; tenant_preference: string | null; closed_reason: string | null; closed_at: Date | null }[];
export const loadOwnerLinks = async (db: Pool, id: string) => (await db.query(`SELECT o.id, o.full_name AS name, o.mobile, po.share_percent::float8 AS share, po.is_primary, po.ended_on::text AS ended_on FROM property_owners po JOIN owners o ON o.id = po.owner_id
  WHERE po.property_id = $1 ORDER BY (po.ended_on IS NOT NULL), o.full_name`, [id])).rows as { id: string; name: string; mobile: string; share: number | null; is_primary: boolean; ended_on: string | null }[];
export const loadArchived = async (db: Pool) => (await db.query(`SELECT p.id, p.flat_number, s.name AS society, p.archived_at, p.archived_reason FROM properties p JOIN societies s ON s.id = p.society_id WHERE p.archived_at IS NOT NULL ORDER BY p.archived_at DESC LIMIT 200`)).rows as { id: string; flat_number: string; society: string; archived_at: Date; archived_reason: string | null }[];
export async function loadSocietyDetail(db: Pool, id: string) {
  const s = (await db.query(`SELECT s.id, s.name, s.address, s.pincode, s.maps_url, s.contact_number, s.manager_name, s.manager_contact, s.notes, s.sub_area_id, sa.name AS sub_area, a.name AS area FROM societies s JOIN sub_areas sa ON sa.id = s.sub_area_id JOIN areas a ON a.id = sa.area_id WHERE s.id = $1 AND s.archived_at IS NULL`, [id])).rows[0]; if (!s) return null;
  const buildings = (await db.query(`SELECT b.id, b.name, b.floors, COALESCE((SELECT json_agg(json_build_object('id', w.id, 'name', w.name, 'floors', w.floors) ORDER BY w.name) FROM wings w WHERE w.building_id = b.id), '[]') AS wings,
    (SELECT count(*)::int FROM properties p WHERE p.building_id = b.id AND p.archived_at IS NULL) AS flats FROM buildings b WHERE b.society_id = $1 ORDER BY b.name`, [id])).rows as { id: string; name: string; floors: number | null; wings: { id: string; name: string; floors: number | null }[]; flats: number }[];
  const flats = (await db.query("SELECT count(*)::int AS n FROM properties WHERE society_id = $1 AND archived_at IS NULL", [id])).rows[0].n as number;
  return { society: s, buildings, subAreas: await loadSubAreas(db), flats };
}
