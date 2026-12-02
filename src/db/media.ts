import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { tx, audit } from "./quick-add";
import { LIMITS, MediaError, kindOf, matchesDeclared, mediaKey, sniff, validateUpload, type MediaKind } from "../lib/media";
import type { Storage } from "../lib/storage";
const ROW = "id, property_id, kind, storage_key, content_type, size_bytes::float8 AS size, caption, is_cover, status, created_at";
export interface MediaRow { id: string; property_id: string; kind: MediaKind; storage_key: string; content_type: string; size: number; caption: string | null; is_cover: boolean; status: string; created_at: Date }

/** Step 1: reserve a slot and hand the phone a short-lived link to upload to. The row stays PENDING until the file is verified. */
export async function initUpload(db: Pool, storage: Storage, actorId: string, input: { propertyId: string; type: string; size: number }) {
  const { kind } = validateUpload(input), id = randomUUID(), key = mediaKey(input.propertyId, id, input.type);
  await tx(db, async c => {
    const p = (await c.query("SELECT archived_at FROM properties WHERE id = $1 FOR UPDATE", [input.propertyId])).rows[0]; if (!p) throw new MediaError("NOT_FOUND"); if (p.archived_at) throw new MediaError("ARCHIVED");
    const n = (await c.query("SELECT count(*)::int AS n FROM property_media WHERE property_id = $1 AND kind = $2 AND deleted_at IS NULL AND (status = 'READY' OR created_at > now() - interval '1 hour')", [input.propertyId, kind])).rows[0].n;
    if (n >= LIMITS[kind].maxPerFlat) throw new MediaError("TOO_MANY");
    await c.query("INSERT INTO property_media(id, property_id, kind, storage_key, content_type, size_bytes, uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7)", [id, input.propertyId, kind, key, input.type, input.size, actorId]);
  });
  return { mediaId: id, upload: await storage.createUpload(key, input.type, LIMITS[kind].maxBytes) };
}
/** Step 2: after the upload, check the file in storage is really what was declared (size and first bytes), then publish it. Anything wrong is deleted. */
export async function completeUpload(db: Pool, storage: Storage, actorId: string, mediaId: string): Promise<MediaRow> {
  const row = (await db.query(`SELECT ${ROW}, size_bytes::float8 AS declared FROM property_media WHERE id = $1 AND deleted_at IS NULL`, [mediaId])).rows[0] as (MediaRow & { declared: number }) | undefined;
  if (!row) throw new MediaError("NOT_FOUND"); if (row.status === "READY") return row;
  const reject = async (code: "SIZE_MISMATCH" | "BAD_FILE" | "TOO_LARGE") => { await storage.delete(row.storage_key).catch(() => {}); await db.query("UPDATE property_media SET deleted_at = now(), purged_at = now(), is_cover = false WHERE id = $1", [mediaId]); throw new MediaError(code); };
  const h = await storage.head(row.storage_key); if (!h) throw new MediaError("UPLOAD_MISSING");
  if (h.size > LIMITS[row.kind].maxBytes) return reject("TOO_LARGE"); if (h.size !== row.declared) return reject("SIZE_MISMATCH");
  if (!matchesDeclared(row.content_type, sniff(await storage.readHead(row.storage_key, 16)))) return reject("BAD_FILE");
  return tx(db, async c => {
    await c.query("UPDATE property_media SET status = 'READY' WHERE id = $1 AND status = 'PENDING'", [mediaId]);
    if (row.kind === "IMAGE") await c.query("UPDATE property_media SET is_cover = true WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM property_media WHERE property_id = $2 AND is_cover AND deleted_at IS NULL)", [mediaId, row.property_id]); // the first photo becomes the cover
    await audit(c, actorId, "media.added", "Property", row.property_id); return (await c.query(`SELECT ${ROW} FROM property_media WHERE id = $1`, [mediaId])).rows[0];
  });
}
export const listMedia = async (db: Pool, propertyId: string) => (await db.query(`SELECT ${ROW} FROM property_media WHERE property_id = $1 AND status = 'READY' AND deleted_at IS NULL ORDER BY is_cover DESC, (kind = 'VIDEO'), created_at`, [propertyId])).rows as MediaRow[];
export async function loadCovers(db: Pool, ids: string[]) {
  if (!ids.length) return new Map<string, { key: string; type: string }>();
  return new Map((await db.query("SELECT property_id, storage_key, content_type FROM property_media WHERE property_id = ANY($1) AND is_cover AND status = 'READY' AND deleted_at IS NULL", [ids])).rows.map(r => [r.property_id as string, { key: r.storage_key as string, type: r.content_type as string }]));
}
export const setCover = (db: Pool, mediaId: string, actorId: string) => tx(db, async c => {
  const m = (await c.query("SELECT property_id, kind FROM property_media WHERE id = $1 AND status = 'READY' AND deleted_at IS NULL FOR UPDATE", [mediaId])).rows[0]; if (!m) throw new MediaError("NOT_FOUND"); if (m.kind !== "IMAGE") throw new MediaError("NOT_IMAGE");
  await c.query("UPDATE property_media SET is_cover = false WHERE property_id = $1 AND is_cover", [m.property_id]); await c.query("UPDATE property_media SET is_cover = true WHERE id = $1", [mediaId]); await audit(c, actorId, "media.cover", "Property", m.property_id);
});
/** The row is removed first (so it disappears at once), then the file. If the file delete fails, the daily job retries it. */
export async function deleteMedia(db: Pool, storage: Storage, mediaId: string, actorId: string) {
  const m = await tx(db, async c => {
    const r = (await c.query("UPDATE property_media SET deleted_at = now(), is_cover = false WHERE id = $1 AND deleted_at IS NULL RETURNING property_id, storage_key, kind, is_cover", [mediaId])).rows[0]; if (!r) throw new MediaError("NOT_FOUND");
    await c.query("UPDATE property_media SET is_cover = true WHERE id = (SELECT id FROM property_media WHERE property_id = $1 AND kind = 'IMAGE' AND status = 'READY' AND deleted_at IS NULL ORDER BY created_at LIMIT 1) AND NOT EXISTS (SELECT 1 FROM property_media WHERE property_id = $1 AND is_cover AND deleted_at IS NULL)", [r.property_id]); // next photo becomes the cover
    await audit(c, actorId, "media.deleted", "Property", r.property_id); return r;
  });
  try { await storage.delete(m.storage_key); await db.query("UPDATE property_media SET purged_at = now() WHERE id = $1", [mediaId]); } catch (e) { console.error(JSON.stringify({ level: "error", message: "media file delete failed; will retry", key: m.storage_key })); }
}
/** Daily: remove uploads that were started but never finished (24h), and retry files whose delete failed. */
export async function cleanupMedia(db: Pool, storage: Storage) {
  await db.query("UPDATE property_media SET deleted_at = now() WHERE status = 'PENDING' AND deleted_at IS NULL AND created_at < now() - interval '24 hours'");
  const rows = (await db.query("SELECT id, storage_key FROM property_media WHERE deleted_at IS NOT NULL AND purged_at IS NULL LIMIT 200")).rows; let purged = 0;
  for (const r of rows) { try { await storage.delete(r.storage_key); await db.query("UPDATE property_media SET purged_at = now() WHERE id = $1", [r.id]); purged++; } catch { /* retried tomorrow */ } }
  return { purged };
}
