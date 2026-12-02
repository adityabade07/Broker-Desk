import { pool } from "@/db/pool";
import { createFlatFromForm } from "@/db/flat-create";
import { apiUser, json, jsonError } from "@/lib/api";
// Used by the Add Flat form when photos or videos are attached: create the flat first, then the browser uploads the files to it.
export async function POST(req: Request) {
  const a = await apiUser(req, "inventory:write"); if ("error" in a) return a.error;
  try { const r = await createFlatFromForm(pool, await req.formData(), a.user.actor.id); return json({ id: r.propertyId, code: r.code }); } catch (e) { return jsonError(e); }
}
