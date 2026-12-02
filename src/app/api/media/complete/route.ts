import { pool } from "@/db/pool";
import { completeUpload } from "@/db/media";
import { apiUser, json, jsonError } from "@/lib/api";
import { getStorage } from "@/lib/storage";
import { MediaError } from "@/lib/media";
export async function POST(req: Request) {
  const a = await apiUser(req, "inventory:write"); if ("error" in a) return a.error;
  try {
    const st = getStorage(); if (!st) throw new MediaError("STORAGE_OFF");
    const b = await req.json().catch(() => ({})), id = String(b.mediaId ?? ""); if (!/^[0-9a-f-]{36}$/.test(id)) throw new MediaError("NOT_FOUND");
    const m = await completeUpload(pool, st, a.user.actor.id, id); return json({ ok: true, id: m.id, kind: m.kind });
  } catch (e) { return jsonError(e); }
}
