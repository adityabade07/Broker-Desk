import { pool } from "@/db/pool";
import { initUpload } from "@/db/media";
import { apiUser, json, jsonError } from "@/lib/api";
import { getStorage } from "@/lib/storage";
import { MediaError } from "@/lib/media";
export async function POST(req: Request) {
  const a = await apiUser(req, "inventory:write"); if ("error" in a) return a.error;
  try {
    const st = getStorage(); if (!st) throw new MediaError("STORAGE_OFF");
    const b = await req.json().catch(() => ({})), propertyId = String(b.propertyId ?? ""); if (!/^[0-9a-f-]{36}$/.test(propertyId)) throw new MediaError("NOT_FOUND");
    return json(await initUpload(pool, st, a.user.actor.id, { propertyId, type: String(b.type ?? ""), size: Number(b.size) }));
  } catch (e) { return jsonError(e); }
}
