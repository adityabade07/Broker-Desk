"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { pool } from "@/db/pool";
import { pgStore } from "@/db/pg-store";
import { applyQuickAdd, applyMarkVacated, applyChangeVacantDate, isDuplicateFlat } from "@/db/quick-add";
import * as Auth from "@/lib/auth-service";
import { assertCan, ForbiddenError } from "@/lib/policy";
import { COOKIE, requireUser } from "@/lib/server";
import { planQuickAdd } from "@/lib/quick-update";
import { societySchema } from "@/lib/geo";
import { istToday } from "@/lib/vacancy";
import { followUpSchema, transitionFollowUp, isDuplicatePending } from "@/lib/followups";
import { mobileSchema } from "@/lib/phone";
import { z } from "zod";
import { applySaveListing, applyCloseListing, applyMoveIn, applyMarkSold, applySaveOwners, applyArchiveFlat, updateSociety, moveSociety, archiveSociety, renameBuilding, renameWing } from "@/db/lifecycle";
import { LifecycleError } from "@/lib/lifecycle";
import { deleteMedia, setCover } from "@/db/media";
import { getStorage } from "@/lib/storage";
import { MediaError } from "@/lib/media";
import { msg } from "@/lib/errors";
import { createFlatFromForm } from "@/db/flat-create";
import { tooMany, record } from "@/db/rate-limit";
import { sendMail, resetEmail } from "@/lib/mailer";
import { areaSchema, subAreaSchema } from "@/lib/geo";
import { propertySchema } from "@/lib/property";
import { tenantSchema } from "@/lib/tenancy";

const back = (path: string, e: unknown) => `${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg(e))}`;
const ok = (path: string, m: string) => `${path}${path.includes("?") ? "&" : "?"}ok=${encodeURIComponent(m)}`;
const str = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined; };
const num = (fd: FormData, k: string) => { const v = str(fd, k); return v === undefined ? undefined : Number(v); };

async function clientIp() { const h = await headers(); return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown"; } // only trustworthy behind your host's proxy
const uid = (s?: string) => (s && /^[0-9a-f-]{36}$/.test(s) ? s : "");
export async function loginAction(fd: FormData) {
  let dest = "/";
  try {
    const ip = await clientIp(); if (await tooMany(pool, ip, "LOGIN_FAIL", 20, 15)) throw { code: "RATE_LIMITED" };
    try {
      const { token } = await Auth.login(pgStore(pool), str(fd, "email") ?? "", str(fd, "password") ?? "", ip);
      (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false", path: "/", maxAge: 7 * 86400 });
    } catch (e: any) { if (e?.code === "INVALID_CREDENTIALS" || e?.code === "LOCKED") await record(pool, ip, "LOGIN_FAIL"); throw e; }
  } catch (e) { dest = back("/login", e); }
  redirect(dest);
}
export async function logoutAction() {
  const jar = await cookies(), t = jar.get(COOKIE)?.value;
  if (t) await Auth.logout(pgStore(pool), t); jar.delete(COOKIE); redirect("/login");
}
export async function createSocietyAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"); let dest: string;
  try {
    assertCan(actor, "inventory:write");
    const d = societySchema.parse({ subAreaId: str(fd, "subAreaId"), name: str(fd, "name"), address: str(fd, "address"), pincode: str(fd, "pincode"), mapsUrl: str(fd, "mapsUrl"), contactNumber: str(fd, "contactNumber"), managerName: str(fd, "managerName"), managerContact: str(fd, "managerContact") });
    const c = await pool.connect();
    try { await c.query("BEGIN");
      const s = (await c.query("INSERT INTO societies(sub_area_id,name,address,pincode,maps_url,contact_number,manager_name,manager_contact) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [d.subAreaId, d.name, d.address, d.pincode, d.mapsUrl ?? null, d.contactNumber ?? null, d.managerName ?? null, d.managerContact ?? null])).rows[0].id;
      await c.query("INSERT INTO buildings(society_id,name) VALUES($1,'Main')", [s]); // every society has at least one building; rename or add more later
      await c.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'society.created','Society',$2)", [actor.id, s]); await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
    dest = ok("/setup", `Society “${d.name}” added with a “Main” building`);
  } catch (e) { dest = back("/setup", e); }
  redirect(dest);
}
async function addChild(fd: FormData, table: "buildings" | "wings", parentCol: "society_id" | "building_id", parentField: string, label: string) {
  const { actor } = await requireUser("inventory:write"); let dest: string;
  try {
    assertCan(actor, "inventory:write"); const parent = str(fd, parentField), name = str(fd, "name");
    if (!parent || !name || name.length > 60) throw Object.assign(new Error("invalid"), { name: "ZodError", issues: [{ path: ["name"], message: "Enter a name and choose where it belongs" }] });
    const id = (await pool.query(`INSERT INTO ${table}(${parentCol},name) VALUES($1,$2) RETURNING id`, [parent, name])).rows[0].id;
    await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,$2,$3,$4)", [actor.id, `${label}.created`, label, id]);
    dest = ok("/setup", `${label} “${name}” added`);
  } catch (e) { dest = back("/setup", e); }
  redirect(dest);
}
export async function createBuildingAction(fd: FormData) { return addChild(fd, "buildings", "society_id", "societyId", "Building"); }
export async function createWingAction(fd: FormData) { return addChild(fd, "wings", "building_id", "buildingId", "Wing"); }

export async function addFlatAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"); let dest: string;
  try {
    assertCan(actor, "inventory:write");
    const r = await createFlatFromForm(pool, fd, actor.id);
    dest = ok(`/flats/${r.propertyId}`, `Flat added (${r.code})`);
  } catch (e) { dest = back("/flats/new", e); }
  redirect(dest);
}
export async function changeDateAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = str(fd, "propertyId") ?? ""; let dest: string;
  try { assertCan(actor, "inventory:write"); await applyChangeVacantDate(pool, id, str(fd, "newDate") ?? "", actor.id); dest = ok(`/flats/${id}`, "Vacating date updated"); } catch (e) { dest = back(`/flats/${id}`, e); }
  redirect(dest);
}
export async function markVacatedAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = str(fd, "propertyId") ?? ""; let dest: string;
  try {
    assertCan(actor, "inventory:write");
    const t = (await pool.query("SELECT id FROM tenancies WHERE property_id = $1 AND status <> 'ENDED'", [id])).rows[0]; if (!t) throw { code: "NOT_FOUND" };
    const rent = num(fd, "rent"); await applyMarkVacated(pool, t.id, str(fd, "movedOut") ?? istToday(), rent ? { rent } : undefined, actor.id);
    dest = ok(`/flats/${id}`, "Tenant move-out confirmed. The tenancy is kept as history.");
  } catch (e) { dest = back(`/flats/${id}`, e); }
  redirect(dest);
}

const safe = (p?: string, fallback = "/followups") => (p && /^\/[^/\\]/.test(p) ? p : fallback); // internal paths only
export async function createFollowUpAction(fd: FormData) {
  const { actor } = await requireUser("followup:manage"), to = safe(str(fd, "returnTo")); let dest: string;
  try {
    assertCan(actor, "followup:manage"); const due = str(fd, "dueAt"); if (!due || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(due)) throw { code: "BAD_DATE" };
    const dueIso = due.length === 16 ? `${due}:00+05:30` : `${due}+05:30`;
    const d = followUpSchema.parse({ purpose: str(fd, "purpose"), dueAt: dueIso, priority: str(fd, "priority") ?? "MEDIUM", notes: str(fd, "notes"), propertyId: str(fd, "propertyId"), ownerId: str(fd, "ownerId"), assigneeId: actor.id });
    const ex = (await pool.query("SELECT purpose, status, property_id, owner_id, tenant_id FROM follow_ups WHERE status = 'PENDING' AND purpose = $1", [d.purpose])).rows.map(r => ({ purpose: r.purpose, status: r.status, propertyId: r.property_id, ownerId: r.owner_id, tenantId: r.tenant_id }));
    if (isDuplicatePending(ex, d)) throw { code: "DUPLICATE_FOLLOWUP" };
    const id = (await pool.query("INSERT INTO follow_ups(property_id,owner_id,assignee_id,purpose,due_at,priority,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", [d.propertyId ?? null, d.ownerId ?? null, actor.id, d.purpose, d.dueAt, d.priority, d.notes ?? null])).rows[0].id;
    await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'followup.created','FollowUp',$2)", [actor.id, id]); dest = ok(to, "Follow-up added");
  } catch (e) { dest = back(to, e); }
  redirect(dest);
}
export async function setFollowUpStatusAction(fd: FormData) {
  const { actor } = await requireUser("followup:manage"), to = safe(str(fd, "returnTo")), id = str(fd, "id") ?? ""; let dest: string;
  try {
    assertCan(actor, "followup:manage"); const next = str(fd, "to") === "CANCELLED" ? "CANCELLED" : "COMPLETED";
    const cur = (await pool.query("SELECT status FROM follow_ups WHERE id = $1", [id])).rows[0]; if (!cur) throw { code: "NOT_FOUND" };
    transitionFollowUp(cur.status, next); await pool.query("UPDATE follow_ups SET status = $2 WHERE id = $1 AND status = 'PENDING'", [id, next]);
    await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,$2,'FollowUp',$3)", [actor.id, `followup.${next.toLowerCase()}`, id]); dest = ok(to, next === "COMPLETED" ? "Marked done" : "Cancelled");
  } catch (e) { dest = back(to, e?.constructor === Error && (e as Error).message === "BAD_TRANSITION" ? { code: "FOLLOWUP_BAD_TRANSITION" } : e); }
  redirect(dest);
}
export async function logContactAction(fd: FormData) {
  const { actor } = await requireUser("contact:read"), to = safe(str(fd, "returnTo"), "/"); let dest: string;
  try {
    assertCan(actor, "contact:read"); const ch = z.enum(["CALL", "WHATSAPP", "SMS", "EMAIL", "VISIT"]).safeParse(str(fd, "channel")); if (!ch.success) throw { code: "BAD_CHANNEL" };
    const o = str(fd, "ownerId") ?? null, p = str(fd, "propertyId") ?? null; if (!o && !p) throw { code: "NOT_FOUND" };
    await pool.query("INSERT INTO contact_logs(owner_id,property_id,channel,note,user_id) VALUES($1,$2,$3,$4,$5)", [o, p, ch.data, (str(fd, "note") ?? "").slice(0, 500) || null, actor.id]); dest = ok(to, "Contact logged");
  } catch (e) { dest = back(to, e); }
  redirect(dest);
}
export async function updateOwnerAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = str(fd, "id") ?? "", to = `/owners/${/^[0-9a-f-]{36}$/.test(id) ? id : ""}`; let dest: string;
  try {
    assertCan(actor, "inventory:write");
    const d = z.object({ fullName: z.string().trim().min(2).max(100), mobile: mobileSchema, altMobile: mobileSchema.optional(), whatsapp: mobileSchema.optional(), email: z.string().trim().toLowerCase().email().optional(), address: z.string().max(300).optional(), preferredContact: z.enum(["CALL", "WHATSAPP", "EMAIL"]).optional(), notes: z.string().max(2000).optional() })
      .parse({ fullName: str(fd, "fullName"), mobile: str(fd, "mobile"), altMobile: str(fd, "altMobile"), whatsapp: str(fd, "whatsapp"), email: str(fd, "email"), address: str(fd, "address"), preferredContact: str(fd, "preferredContact"), notes: str(fd, "notes") });
    const r = await pool.query("UPDATE owners SET full_name=$8, mobile=$9, alt_mobile=$2, whatsapp=$3, email=$4, address=$5, preferred_contact=$6, notes=$7 WHERE id=$1", [id, d.altMobile ?? null, d.whatsapp ?? null, d.email ?? null, d.address ?? null, d.preferredContact ?? null, d.notes ?? null, d.fullName, d.mobile]);
    if (!r.rowCount) throw { code: "NOT_FOUND" }; await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'owner.updated','Owner',$2)", [actor.id, id]); dest = ok(to, "Owner details saved");
  } catch (e) { dest = back(to, e); }
  redirect(dest);
}

export async function requestResetAction(fd: FormData) {
  try { // the answer is always the same, so this form can't be used to discover which emails have accounts
    const ip = await clientIp(), email = (str(fd, "email") ?? "").toLowerCase();
    if (!(await tooMany(pool, ip, "RESET_REQUEST", 5, 60))) {
      await record(pool, ip, "RESET_REQUEST"); const store = pgStore(pool), token = await Auth.requestPasswordReset(store, email);
      if (token) {
        const u = (await store.userByEmail(email))!, base = process.env.APP_URL ?? (process.env.NODE_ENV === "production" ? null : `http://${(await headers()).get("host")}`);
        if (!base) throw new Error("APP_URL must be set in production so reset links can't be forged via the Host header");
        await sendMail({ to: u.email, ...resetEmail(u.name, `${base.replace(/\/$/, "")}/reset-password?token=${token}`) });
      }
    }
  } catch (e) { console.error("password reset email failed:", e); }
  redirect(ok("/forgot-password", "If that email belongs to an account, a reset link is on its way."));
}
export async function resetPasswordAction(fd: FormData) {
  const token = str(fd, "token") ?? ""; let dest: string;
  try { const pw = str(fd, "password") ?? ""; if (pw !== (str(fd, "confirm") ?? "")) throw { code: "PASSWORD_MISMATCH" }; await Auth.resetPassword(pgStore(pool), token, pw); dest = ok("/login", "Password changed. Please sign in."); }
  catch (e) { dest = back(`/reset-password?token=${encodeURIComponent(token)}`, e); }
  redirect(dest);
}
export async function createUserAction(fd: FormData) {
  const { actor } = await requireUser("user:manage"); let dest: string;
  try { const u = await Auth.createUser(pgStore(pool), actor, { name: str(fd, "name"), email: str(fd, "email"), password: str(fd, "password"), role: str(fd, "role") }); dest = ok("/users", `User ${u.email} added`); } catch (e) { dest = back("/users", e); }
  redirect(dest);
}
export async function updateUserAccessAction(fd: FormData) {
  const { actor } = await requireUser("user:manage"), id = str(fd, "userId") ?? ""; let dest: string;
  try {
    const role = str(fd, "role"), active = str(fd, "active"), patch: { role?: any; isActive?: boolean } = {};
    if (role) { if (!["SUPER_ADMIN", "BROKER", "EMPLOYEE"].includes(role)) throw { code: "NOT_FOUND" }; patch.role = role; } if (active) patch.isActive = active === "true";
    if (id === actor.id && ((patch.role && patch.role !== actor.role) || patch.isActive === false)) throw { code: "SELF_CHANGE" };
    await Auth.updateUserAccess(pgStore(pool), actor, id, patch); dest = ok("/users", "User updated");
  } catch (e) { dest = back("/users", e); }
  redirect(dest);
}
export async function updateFlatAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "id")); let dest: string;
  try {
    assertCan(actor, "inventory:write"); const p = propertySchema.parse({ flatNumber: str(fd, "flatNumber"), floor: num(fd, "floor"), bhk: str(fd, "bhk"), carpetSqft: num(fd, "carpetSqft"), builtUpSqft: num(fd, "builtUpSqft"), furnishing: str(fd, "furnishing"), parking: str(fd, "parking"),
      amenities: (str(fd, "amenities") ?? "").split(",").map(x => x.trim()).filter(Boolean), brokerNotes: str(fd, "notes") });
    const r = await pool.query("UPDATE properties SET flat_number=$2, floor=$3, bhk=$4, carpet_sqft=$5, built_up_sqft=$6, furnishing=$7, parking=$8, amenities=$9, broker_notes=$10, is_not_available=$11 WHERE id=$1 AND archived_at IS NULL",
      [id, p.flatNumber, p.floor, p.bhk, p.carpetSqft ?? null, p.builtUpSqft ?? null, p.furnishing ?? null, p.parking ?? null, p.amenities, p.brokerNotes ?? null, fd.get("unavailable") === "on"]);
    if (!r.rowCount) throw { code: "NOT_FOUND" }; await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'property.updated','Property',$2)", [actor.id, id]); dest = ok(`/flats/${id}`, "Flat updated");
  } catch (e) { dest = back(id ? `/flats/${id}/edit` : "/flats", e); }
  redirect(dest);
}
export async function verifyFlatAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "id")); let dest: string;
  try { assertCan(actor, "inventory:write"); const r = await pool.query("UPDATE properties SET last_verified_at = now() WHERE id = $1 AND archived_at IS NULL", [id]); if (!r.rowCount) throw { code: "NOT_FOUND" }; dest = ok(`/flats/${id}`, "Marked as verified today"); } catch (e) { dest = back(id ? `/flats/${id}` : "/flats", e); }
  redirect(dest);
}
export async function updateTenantAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try {
    assertCan(actor, "inventory:write");
    const person = tenantSchema.parse({ fullName: str(fd, "tenantName"), mobile: str(fd, "tenantMobile"), altMobile: str(fd, "altMobile"), email: str(fd, "email"), emergencyContact: str(fd, "emergency"), notes: str(fd, "notes") });
    const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").optional();
    const t = z.object({ rent: z.number().positive().max(10_000_000), deposit: z.number().min(0).max(100_000_000).optional(), moveIn: ymd, agreementStart: ymd, agreementEnd: ymd })
      .parse({ rent: num(fd, "rent"), deposit: num(fd, "deposit"), moveIn: str(fd, "moveIn"), agreementStart: str(fd, "agreementStart"), agreementEnd: str(fd, "agreementEnd") });
    const c = await pool.connect();
    try { await c.query("BEGIN");
      const cur = (await c.query("SELECT tn.id, tn.tenant_id FROM tenancies tn JOIN properties p ON p.id = tn.property_id WHERE tn.property_id = $1 AND p.archived_at IS NULL AND tn.status <> 'ENDED' FOR UPDATE OF tn", [id])).rows[0]; if (!cur) throw { code: "NOT_FOUND" };
      await c.query("UPDATE tenants SET full_name=$2, mobile=$3, alt_mobile=$4, email=$5, emergency_contact=$6, notes=$7 WHERE id=$1", [cur.tenant_id, person.fullName, person.mobile, person.altMobile ?? null, person.email ?? null, person.emergencyContact ?? null, person.notes ?? null]);
      await c.query("UPDATE tenancies SET monthly_rent=$2, deposit=$3, move_in_date=$4, agreement_start=$5, agreement_end=$6 WHERE id=$1", [cur.id, t.rent, t.deposit ?? null, t.moveIn ?? null, t.agreementStart ?? null, t.agreementEnd ?? null]);
      await c.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'tenancy.updated','Tenancy',$2)", [actor.id, cur.id]); await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
    dest = ok(`/flats/${id}`, "Tenant and agreement saved");
  } catch (e) { dest = back(id ? `/flats/${id}` : "/flats", e); }
  redirect(dest);
}
export async function addAreaAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"); let dest: string;
  try { assertCan(actor, "inventory:write"); const d = areaSchema.parse({ name: str(fd, "name"), location: str(fd, "location") }); const id = (await pool.query("INSERT INTO areas(name,location) VALUES($1,$2) RETURNING id", [d.name, d.location ?? null])).rows[0].id;
    await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'area.created','Area',$2)", [actor.id, id]); dest = ok("/setup", `Area “${d.name}” added`); } catch (e) { dest = back("/setup", e); }
  redirect(dest);
}
export async function addSubAreaAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"); let dest: string;
  try { assertCan(actor, "inventory:write"); const d = subAreaSchema.parse({ areaId: str(fd, "areaId"), name: str(fd, "name") }); const id = (await pool.query("INSERT INTO sub_areas(area_id,name) VALUES($1,$2) RETURNING id", [d.areaId, d.name])).rows[0].id;
    await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'subarea.created','SubArea',$2)", [actor.id, id]); dest = ok("/setup", `Sub-area “${d.name}” added`); } catch (e) { dest = back("/setup", e); }
  redirect(dest);
}
export async function markNotificationsReadAction() {
  const { actor } = await requireUser(); await pool.query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [actor.id]); redirect("/notifications");
}

export async function changePasswordAction(fd: FormData) {
  const { actor } = await requireUser(); let dest: string;
  try {
    const next = str(fd, "newPassword") ?? ""; if (next !== (str(fd, "confirm") ?? "")) throw { code: "PASSWORD_MISMATCH" };
    await Auth.changePassword(pgStore(pool), actor, str(fd, "current") ?? "", next); (await cookies()).delete(COOKIE); dest = ok("/login", "Password changed. Please sign in again.");
  } catch (e) { dest = back("/account", e); }
  redirect(dest);
}

// ---- listings, tenants, sales, owners, archive (flat page) ----
const flatDest = (id: string, m?: string) => (m ? ok(`/flats/${id}`, m) : `/flats/${id}`);
export async function saveListingAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try {
    assertCan(actor, "inventory:write"); const type = str(fd, "type"), rent = type === "RENT";
    await applySaveListing(pool, id, { type, price: num(fd, "price"), ...(rent ? { deposit: num(fd, "deposit"), maintenance: num(fd, "maintenance"), tenantPreference: str(fd, "tenantPreference") } : {}), availableFrom: str(fd, "availableFrom"), isNegotiable: fd.get("isNegotiable") === "on", terms: str(fd, "terms"), status: str(fd, "status") }, actor.id);
    dest = flatDest(id, `${rent ? "Rent" : "Sale"} listing saved`);
  } catch (e) { dest = back(flatDest(id), e); }
  redirect(dest);
}
export async function closeListingAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try { assertCan(actor, "inventory:write"); await applyCloseListing(pool, id, str(fd, "type") ?? "", str(fd, "reason") ?? "", actor.id); dest = flatDest(id, "Listing closed"); } catch (e) { dest = back(flatDest(id), e); }
  redirect(dest);
}
export async function moveInAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try {
    assertCan(actor, "inventory:write");
    await applyMoveIn(pool, id, { tenant: { fullName: str(fd, "tenantName"), mobile: str(fd, "tenantMobile"), altMobile: str(fd, "altMobile") }, tenancy: { moveInDate: str(fd, "moveIn"), monthlyRent: num(fd, "rent"), deposit: num(fd, "deposit"), agreementStart: str(fd, "agreementStart"), agreementEnd: str(fd, "agreementEnd"), expectedMoveOut: str(fd, "expectedMoveOut") } }, actor.id);
    dest = flatDest(id, "Tenant added. The rent listing was closed as rented.");
  } catch (e) { dest = back(flatDest(id), e); }
  redirect(dest);
}
export async function markSoldAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try {
    assertCan(actor, "inventory:write"); const name = str(fd, "buyerName"), mobile = str(fd, "buyerMobile");
    await applyMarkSold(pool, id, { soldOn: str(fd, "soldOn"), newOwner: name || mobile ? { fullName: name, mobile } : undefined }, actor.id); dest = flatDest(id, "Marked as sold. Listings were closed.");
  } catch (e) { dest = back(flatDest(id), e); }
  redirect(dest);
}
export async function saveOwnersAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "propertyId")); let dest: string;
  try {
    assertCan(actor, "inventory:write"); const shares: Record<string, number | undefined> = {}, removeIds: string[] = [];
    for (const [k, v] of fd.entries()) {
      if (typeof v !== "string") continue;
      if (k.startsWith("share_") && uid(k.slice(6))) { const n = v.trim() === "" ? undefined : Number(v); if (n !== undefined && !Number.isFinite(n)) throw new LifecycleError("OWNER_ERRORS", ["Shares must be numbers between 0 and 100"]); shares[k.slice(6)] = n; }
      else if (k.startsWith("remove_") && uid(k.slice(7))) removeIds.push(k.slice(7));
    }
    const ns = num(fd, "newShare"); if (ns !== undefined && !Number.isFinite(ns)) throw new LifecycleError("OWNER_ERRORS", ["Shares must be numbers between 0 and 100"]);
    await applySaveOwners(pool, id, { shares, primaryId: str(fd, "primary") ?? "", removeIds, add: { fullName: str(fd, "newName"), mobile: str(fd, "newMobile"), share: ns } }, actor.id); dest = flatDest(id, "Owners updated");
  } catch (e) { dest = back(flatDest(id), e); }
  redirect(dest);
}
export async function archiveFlatAction(fd: FormData) {
  const { actor } = await requireUser("inventory:delete"), id = uid(str(fd, "propertyId")), archive = str(fd, "archive") !== "false"; let dest: string;
  try { assertCan(actor, "inventory:delete"); await applyArchiveFlat(pool, id, archive, (str(fd, "reason") ?? "").slice(0, 200) || null, actor.id); dest = archive ? ok("/flats", "Flat archived. You can restore it from “Archived flats”.") : flatDest(id, "Flat restored"); }
  catch (e) { dest = back(archive ? flatDest(id) : "/flats/archived", e); }
  redirect(dest);
}
// ---- societies, buildings, wings ----
export async function updateSocietyAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "id")), to = `/societies/${id}`; let dest: string;
  try { assertCan(actor, "inventory:write"); await updateSociety(pool, id, { name: str(fd, "name"), address: str(fd, "address"), pincode: str(fd, "pincode"), mapsUrl: str(fd, "mapsUrl"), contactNumber: str(fd, "contactNumber"), managerName: str(fd, "managerName"), managerContact: str(fd, "managerContact"), notes: str(fd, "notes") }, actor.id); dest = ok(to, "Society saved"); } catch (e) { dest = back(id ? to : "/setup", e); }
  redirect(dest);
}
export async function moveSocietyAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), id = uid(str(fd, "id")), to = `/societies/${id}`; let dest: string;
  try { assertCan(actor, "inventory:write"); await moveSociety(pool, id, str(fd, "subAreaId") ?? "", fd.get("confirm") === "on", actor.id); dest = ok(to, "Society moved. Its flats moved with it."); } catch (e) { dest = back(id ? to : "/setup", e); }
  redirect(dest);
}
export async function archiveSocietyAction(fd: FormData) {
  const { actor } = await requireUser("inventory:delete"), id = uid(str(fd, "id")); let dest: string;
  try { assertCan(actor, "inventory:delete"); await archiveSociety(pool, id, actor.id); dest = ok("/setup", "Society archived"); } catch (e) { dest = back(id ? `/societies/${id}` : "/setup", e); }
  redirect(dest);
}
export async function renameBuildingAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), to = `/societies/${uid(str(fd, "societyId"))}`; let dest: string;
  try { assertCan(actor, "inventory:write"); await renameBuilding(pool, uid(str(fd, "id")), { name: str(fd, "name"), floors: num(fd, "floors") }, actor.id); dest = ok(to, "Building saved"); } catch (e) { dest = back(to, e); }
  redirect(dest);
}
export async function renameWingAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), to = `/societies/${uid(str(fd, "societyId"))}`; let dest: string;
  try { assertCan(actor, "inventory:write"); await renameWing(pool, uid(str(fd, "id")), { name: str(fd, "name"), floors: num(fd, "floors") }, actor.id); dest = ok(to, "Wing saved"); } catch (e) { dest = back(to, e); }
  redirect(dest);
}

export async function setCoverAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), pid = uid(str(fd, "propertyId")); let dest: string;
  try { assertCan(actor, "inventory:write"); await setCover(pool, uid(str(fd, "mediaId")), actor.id); dest = ok(`/flats/${pid}`, "Cover photo changed"); } catch (e) { dest = back(`/flats/${pid}`, e); }
  redirect(dest);
}
export async function deleteMediaAction(fd: FormData) {
  const { actor } = await requireUser("inventory:write"), pid = uid(str(fd, "propertyId")); let dest: string;
  try { assertCan(actor, "inventory:write"); const st = getStorage(); if (!st) throw new MediaError("STORAGE_OFF"); await deleteMedia(pool, st, uid(str(fd, "mediaId")), actor.id); dest = ok(`/flats/${pid}`, "Deleted"); } catch (e) { dest = back(`/flats/${pid}`, e); }
  redirect(dest);
}
