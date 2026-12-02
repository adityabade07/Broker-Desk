import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import pg from "pg";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { migrate } from "../src/db/migrate";
import { initUpload, completeUpload, listMedia, loadCovers, setCover, deleteMedia, cleanupMedia } from "../src/db/media";
import { LocalStorage, type Storage } from "../src/lib/storage";
import { LIMITS } from "../src/lib/media";
const url = process.env.TEST_DATABASE_URL, fx = (n: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", n)));

describe.skipIf(!url)("photos and videos on PostgreSQL", () => {
  let db: pg.Pool, dir: string, st: LocalStorage, actor: string, flat: string, flat2: string;
  beforeAll(async () => { db = new pg.Pool({ connectionString: url }); await migrate(db); dir = mkdtempSync(join(tmpdir(), "dbmedia-")); st = new LocalStorage(dir, "test-secret-0123456789"); });
  afterAll(async () => { await db.end(); rmSync(dir, { recursive: true, force: true }); });
  beforeEach(async () => {
    await db.query("TRUNCATE users, areas, owners, tenants, notifications, activity_logs RESTART IDENTITY CASCADE");
    const one = async (q: string, p: any[] = []) => (await db.query(q + " RETURNING id", p)).rows[0].id as string;
    actor = await one("INSERT INTO users(name,email,password_hash,role) VALUES('Asha','a@x.in','h','BROKER')");
    const area = await one("INSERT INTO areas(name) VALUES('Pune')"), sub = await one("INSERT INTO sub_areas(area_id,name) VALUES($1,'Wagholi')", [area]);
    const soc = await one("INSERT INTO societies(sub_area_id,name,address,pincode) VALUES($1,'Green Valley','Survey 12, Wagholi','412207')", [sub]), b = await one("INSERT INTO buildings(society_id,name) VALUES($1,'Main')", [soc]);
    const mk = (n: string) => one("INSERT INTO properties(society_id,building_id,flat_number,floor,bhk) VALUES($1,$2,$3,1,'2BHK')", [soc, b, n]); flat = await mk("101"); flat2 = await mk("102");
  });
  const q = async (sql: string, p: any[] = []) => (await db.query(sql, p)).rows;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: any) => e.code ?? e.name);
  /** The whole flow a phone performs: reserve, upload straight to storage, then confirm. */
  async function upload(file: string, type: string, o: { property?: string; declaredSize?: number; storage?: Storage } = {}) {
    const bytes = fx(file), s = o.storage ?? st, init = await initUpload(db, s, actor, { propertyId: o.property ?? flat, type, size: o.declaredSize ?? bytes.length });
    const key = (await q("SELECT storage_key FROM property_media WHERE id = $1", [init.mediaId]))[0].storage_key; if (s instanceof LocalStorage) await s.put(key, Readable.from([bytes]), 200 * 1024 * 1024);
    return { id: init.mediaId, key, init };
  }

  it("reserve, upload, confirm: the first photo becomes the cover, videos never do, and photos list before videos", async () => {
    const v = await upload("tour.mp4", "video/mp4"), a = await upload("photo.jpg", "image/jpeg"), b = await upload("photo.png", "image/png");
    for (const x of [v, a, b]) expect((await completeUpload(db, st, actor, x.id)).status).toBe("READY");
    const rows = await listMedia(db, flat); expect(rows.map(r => [r.kind, r.is_cover])).toEqual([["IMAGE", true], ["IMAGE", false], ["VIDEO", false]]); expect(rows[0].id).toBe(a.id);
    expect((await loadCovers(db, [flat, flat2])).get(flat)?.key).toBe(a.key); expect((await loadCovers(db, [flat, flat2])).has(flat2)).toBe(false);
  });
  it("nothing shows until it is confirmed, and confirming twice is harmless", async () => {
    const a = await upload("photo.jpg", "image/jpeg"); expect(await listMedia(db, flat)).toEqual([]);
    await completeUpload(db, st, actor, a.id); await completeUpload(db, st, actor, a.id); expect(await listMedia(db, flat)).toHaveLength(1);
  });
  it("a missing upload is reported and can be retried", async () => {
    const init = await initUpload(db, st, actor, { propertyId: flat, type: "image/jpeg", size: 100 });
    expect(await code(completeUpload(db, st, actor, init.mediaId))).toBe("UPLOAD_MISSING"); expect((await q("SELECT status, deleted_at FROM property_media"))[0]).toMatchObject({ status: "PENDING", deleted_at: null });
  });
  it("text renamed to .jpg is rejected and the file is removed", async () => {
    const x = await upload("fake.jpg", "image/jpeg"); expect(await code(completeUpload(db, st, actor, x.id))).toBe("BAD_FILE");
    expect(await st.head(x.key)).toBeNull(); expect(await listMedia(db, flat)).toEqual([]); expect((await q("SELECT purged_at IS NOT NULL AS p FROM property_media"))[0].p).toBe(true);
  });
  it("a photo declared as a video (or the reverse) is rejected", async () => {
    expect(await code(completeUpload(db, st, actor, (await upload("photo.jpg", "video/mp4")).id))).toBe("BAD_FILE");
    expect(await code(completeUpload(db, st, actor, (await upload("tour.mp4", "image/jpeg")).id))).toBe("BAD_FILE");
  });
  it("a file whose size differs from what was declared is rejected and removed", async () => {
    const x = await upload("photo.jpg", "image/jpeg", { declaredSize: 5 }); expect(await code(completeUpload(db, st, actor, x.id))).toBe("SIZE_MISMATCH"); expect(await st.head(x.key)).toBeNull();
  });
  it("refuses unsupported types, bad sizes, unknown and archived flats", async () => {
    for (const type of ["image/svg+xml", "image/gif", "application/pdf"]) expect(await code(initUpload(db, st, actor, { propertyId: flat, type, size: 10 }))).toBe("BAD_TYPE");
    expect(await code(initUpload(db, st, actor, { propertyId: flat, type: "image/jpeg", size: LIMITS.IMAGE.maxBytes + 1 }))).toBe("TOO_LARGE"); expect(await code(initUpload(db, st, actor, { propertyId: flat, type: "video/mp4", size: 0 }))).toBe("TOO_LARGE");
    expect(await code(initUpload(db, st, actor, { propertyId: "00000000-0000-4000-8000-000000000000", type: "image/jpeg", size: 10 }))).toBe("NOT_FOUND");
    await db.query("UPDATE properties SET archived_at = now() WHERE id = $1", [flat]); expect(await code(initUpload(db, st, actor, { propertyId: flat, type: "image/jpeg", size: 10 }))).toBe("ARCHIVED");
  });
  it("caps videos per flat (and other flats are unaffected)", async () => {
    for (let i = 0; i < LIMITS.VIDEO.maxPerFlat; i++) await initUpload(db, st, actor, { propertyId: flat, type: "video/mp4", size: 1000 });
    expect(await code(initUpload(db, st, actor, { propertyId: flat, type: "video/mp4", size: 1000 }))).toBe("TOO_MANY"); expect(await code(initUpload(db, st, actor, { propertyId: flat2, type: "video/mp4", size: 1000 }))).toBe("ok");
    expect(await code(initUpload(db, st, actor, { propertyId: flat, type: "image/jpeg", size: 1000 }))).toBe("ok"); // the photo cap is separate
  });
  it("the cover can be switched, only to a photo, and the database allows just one", async () => {
    const a = await upload("photo.jpg", "image/jpeg"), b = await upload("photo.png", "image/png"), v = await upload("tour.mp4", "video/mp4"); for (const x of [a, b, v]) await completeUpload(db, st, actor, x.id);
    await setCover(db, b.id, actor); expect((await listMedia(db, flat))[0].id).toBe(b.id); expect(await code(setCover(db, v.id, actor))).toBe("NOT_IMAGE"); expect(await code(setCover(db, "nope", actor))).toBe("NOT_FOUND");
    expect(await code(db.query("UPDATE property_media SET is_cover = true WHERE id = $1", [a.id]))).toBe("23505"); expect(await code(db.query("UPDATE property_media SET is_cover = true WHERE id = $1", [v.id]))).toBe("23514");
  });
  it("deleting removes the file, hides it at once, and promotes the next photo to cover", async () => {
    const a = await upload("photo.jpg", "image/jpeg"), b = await upload("photo.png", "image/png"); for (const x of [a, b]) await completeUpload(db, st, actor, x.id);
    await deleteMedia(db, st, a.id, actor); expect(await st.head(a.key)).toBeNull(); const rows = await listMedia(db, flat); expect(rows.map(r => [r.id, r.is_cover])).toEqual([[b.id, true]]);
    expect(await code(deleteMedia(db, st, a.id, actor))).toBe("NOT_FOUND"); expect((await q("SELECT purged_at IS NOT NULL AS p FROM property_media WHERE id = $1", [a.id]))[0].p).toBe(true);
  });
  it("if the file delete fails the row is still hidden, and the daily job finishes the job later", async () => {
    const a = await upload("photo.jpg", "image/jpeg"); await completeUpload(db, st, actor, a.id);
    const broken: Storage = { ...st, driver: "local", delete: async () => { throw new Error("storage down"); } } as any; await deleteMedia(db, broken, a.id, actor);
    expect(await listMedia(db, flat)).toEqual([]); expect((await q("SELECT purged_at FROM property_media"))[0].purged_at).toBeNull(); expect(await st.head(a.key)).not.toBeNull();
    expect(await cleanupMedia(db, st)).toEqual({ purged: 1 }); expect(await st.head(a.key)).toBeNull(); expect((await cleanupMedia(db, st)).purged).toBe(0);
  });
  it("the daily job removes uploads abandoned for 24 hours but leaves recent ones alone", async () => {
    const stale = await upload("photo.jpg", "image/jpeg"), fresh = await upload("photo.png", "image/png");
    await db.query("UPDATE property_media SET created_at = now() - interval '25 hours' WHERE id = $1", [stale.id]);
    expect(await cleanupMedia(db, st)).toEqual({ purged: 1 }); expect(await st.head(stale.key)).toBeNull(); expect(await st.head(fresh.key)).not.toBeNull(); expect((await q("SELECT count(*)::int AS n FROM property_media WHERE deleted_at IS NULL"))[0].n).toBe(1);
  });
  it("the database refuses a video marked as an image, a bad type, or a cover video", async () => {
    const ins = (kind: string, type: string, cover = false) => db.query("INSERT INTO property_media(property_id,kind,storage_key,content_type,size_bytes,is_cover,uploaded_by) VALUES($1,$2,$3,$4,10,$5,$6)", [flat, kind, `flats/x/${Math.random()}`, type, cover, actor]);
    expect(await code(ins("IMAGE", "video/mp4"))).toBe("23514"); expect(await code(ins("IMAGE", "image/gif"))).toBe("23514"); expect(await code(ins("VIDEO", "video/mp4", true))).toBe("23514");
  });
});
