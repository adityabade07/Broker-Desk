import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import S3rver from "s3rver";
import { sniff, matchesDeclared, validateUpload, inferType, mediaKey, KEY_RE, kindOf, LIMITS } from "../src/lib/media";
import { sign, verify } from "../src/lib/signing";
import { LocalStorage, S3Storage, storageFromEnv } from "../src/lib/storage";
const fx = (n: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", n)));
const code = async (p: Promise<unknown> | (() => unknown)) => { try { await (typeof p === "function" ? p() : p); return "ok"; } catch (e: any) { return e.code ?? e.name; } };
const PID = "11111111-1111-4111-8111-111111111111", MID = "22222222-2222-4222-8222-222222222222";

describe("file rules", () => {
  it.each([["photo.jpg", "image/jpeg"], ["photo.png", "image/png"], ["photo.webp", "image/webp"], ["tour.mp4", "video/mp4"], ["tour.mov", "video/quicktime"], ["tour.webm", "video/webm"]])("recognises the real %s by its first bytes", (f, t) => expect(sniff(fx(f))).toBe(t));
  it("does not recognise text pretending to be a photo, or empty data", () => { expect(sniff(fx("fake.jpg"))).toBeNull(); expect(sniff(new Uint8Array(0))).toBeNull(); });
  it("mp4 and mov are interchangeable labels, nothing else is", () => {
    expect(matchesDeclared("video/quicktime", "video/mp4")).toBe(true); expect(matchesDeclared("image/jpeg", "image/jpeg")).toBe(true);
    expect(matchesDeclared("image/jpeg", "image/png")).toBe(false); expect(matchesDeclared("image/jpeg", "video/mp4")).toBe(false); expect(matchesDeclared("image/jpeg", null)).toBe(false);
  });
  it("accepts only the six allowed types and sizes within limits", async () => {
    expect(validateUpload({ type: "video/mp4", size: 5_000_000 })).toEqual({ kind: "VIDEO" });
    for (const t of ["image/svg+xml", "image/gif", "application/pdf", "text/html", ""]) expect(await code(() => validateUpload({ type: t, size: 100 }))).toBe("BAD_TYPE");
    expect(await code(() => validateUpload({ type: "image/jpeg", size: LIMITS.IMAGE.maxBytes + 1 }))).toBe("TOO_LARGE"); expect(await code(() => validateUpload({ type: "video/mp4", size: LIMITS.VIDEO.maxBytes + 1 }))).toBe("TOO_LARGE");
    for (const s of [0, -5, NaN]) expect(await code(() => validateUpload({ type: "image/jpeg", size: s }))).toBe("TOO_LARGE");
  });
  it("infers the type when an Android browser reports none, and keeps iPhone HEIC for conversion", () => {
    expect(inferType("VID_001.MP4", "")).toBe("video/mp4"); expect(inferType("IMG_001.MOV", "")).toBe("video/quicktime"); expect(inferType("IMG_001.HEIC", "")).toBe("image/heic"); expect(inferType("a.jpeg", "application/octet-stream")).toBe("image/jpeg");
  });
  it("keys are generated, well-formed and impossible to traverse", () => {
    const k = mediaKey(PID, MID, "video/quicktime"); expect(k).toBe(`flats/${PID}/${MID}.mov`); expect(KEY_RE.test(k)).toBe(true); expect(kindOf("video/quicktime")).toBe("VIDEO");
    for (const bad of [`../flats/${PID}/${MID}.jpg`, `flats/${PID}/../../x.jpg`, `flats/${PID}/${MID}.svg`, `flats/${PID}/${MID}.jpg/../x`, "flats/x/y.jpg", `/flats/${PID}/${MID}.jpg`]) expect(KEY_RE.test(bad)).toBe(false);
  });
});
describe("signed links", () => {
  const S = "test-secret-0123456789";
  it("verify when untouched, and fail when anything changes or expires", () => {
    const q = new URLSearchParams(sign({ op: "get", key: "k", exp: 2_000_000_000 }, S));
    expect(verify(q, S, 1_000_000_000)).toMatchObject({ op: "get", key: "k" });
    const t = new URLSearchParams(q); t.set("key", "other"); expect(verify(t, S, 1_000_000_000)).toBeNull();
    const a = new URLSearchParams(q); a.append("max", "999"); expect(verify(a, S, 1_000_000_000)).toBeNull();
    const d = new URLSearchParams(q); d.delete("op"); expect(verify(d, S, 1_000_000_000)).toBeNull();
    expect(verify(q, "another-secret-0123456", 1_000_000_000)).toBeNull(); expect(verify(q, S, 2_000_000_001)).toBeNull(); expect(verify(new URLSearchParams("exp=2000000000"), S, 1)).toBeNull();
  });
});
describe("storage from environment", () => {
  it("production never guesses: no driver means uploads are off; local needs a real secret; s3 needs all its settings", () => {
    expect(storageFromEnv({ NODE_ENV: "production" })).toBeNull();
    expect(() => storageFromEnv({ NODE_ENV: "production", STORAGE_DRIVER: "local" })).toThrow("MEDIA_SECRET"); expect(() => storageFromEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "b" })).toThrow("S3_REGION");
    expect(storageFromEnv({ NODE_ENV: "production", STORAGE_DRIVER: "local", MEDIA_SECRET: "x".repeat(20) })?.driver).toBe("local");
    expect(storageFromEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "b", S3_REGION: "ap-south-1", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "s" })?.driver).toBe("s3"); expect(storageFromEnv({ NODE_ENV: "development" })?.driver).toBe("local");
  });
});
describe("local storage", () => {
  let dir: string, st: LocalStorage; const key = `flats/${PID}/${MID}.jpg`;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "media-")); st = new LocalStorage(dir, "test-secret-0123456789"); }); afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it("stores, measures, peeks at the first bytes, and deletes", async () => {
    expect(await st.head(key)).toBeNull(); await st.put(key, Readable.from([fx("photo.jpg")]), 1_000_000);
    expect(await st.head(key)).toEqual({ size: fx("photo.jpg").length }); expect(sniff(await st.readHead(key, 16))).toBe("image/jpeg");
    const { size, stream } = await st.open(key, 0, 9), chunks: Buffer[] = []; for await (const c of stream) chunks.push(c as Buffer); expect(size).toBe(fx("photo.jpg").length); expect(Buffer.concat(chunks).length).toBe(10);
    await st.delete(key); expect(await st.head(key)).toBeNull(); await st.delete(key); // deleting twice is fine
  });
  it("refuses an upload over the limit and leaves no partial file behind", async () => {
    expect(await code(st.put(key, Readable.from([Buffer.alloc(600), Buffer.alloc(600)]), 1000))).toBe("TOO_LARGE");
    expect(await st.head(key)).toBeNull(); expect(readdirSync(join(dir, "flats", PID)).filter(f => f.endsWith(".part"))).toEqual([]);
  });
  it("refuses keys that try to leave the folder", async () => {
    for (const bad of ["../../etc/passwd", `flats/${PID}/../../../x.jpg`, `flats/${PID}/${MID}.exe`]) { expect(await code(st.head(bad))).toBe("BAD_LINK"); expect(await code(st.createUpload(bad, "image/jpeg", 1))).toBe("BAD_LINK"); }
  });
  it("creates signed links that name the operation, type and size cap", async () => {
    const up = await st.createUpload(key, "image/jpeg", 5000), q = new URLSearchParams(up.url.split("?")[1]);
    expect(up).toMatchObject({ method: "PUT", headers: { "Content-Type": "image/jpeg" } }); expect(verify(q, st.secret)).toMatchObject({ op: "put", key, type: "image/jpeg", max: "5000" });
    expect(verify(new URLSearchParams((await st.signedUrl(key, "image/jpeg")).split("?")[1]), st.secret)).toMatchObject({ op: "get" });
  });
});
describe("S3-compatible storage (against a fake S3 server)", () => {
  let server: S3rver, dir: string, st: S3Storage; const key = `flats/${PID}/${MID}.jpg`;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "s3-")); server = new S3rver({ port: 4570, address: "127.0.0.1", silent: true, directory: dir, configureBuckets: [{ name: "media", configs: [] }] }); await server.run();
    st = new S3Storage({ bucket: "media", region: "us-east-1", accessKeyId: "S3RVER", secretAccessKey: "S3RVER", endpoint: "http://127.0.0.1:4570", forcePathStyle: true });
  }); afterAll(async () => { await server.close(); rmSync(dir, { recursive: true, force: true }); });
  it("uploads with a signed link, verifies, serves with Range, and deletes", async () => {
    const bytes = fx("photo.jpg"), up = await st.createUpload(key, "image/jpeg", 1_000_000);
    expect(await st.head(key)).toBeNull();
    const put = await fetch(up.url, { method: "PUT", headers: up.headers, body: bytes }); expect(put.status).toBe(200);
    expect(await st.head(key)).toEqual({ size: bytes.length }); expect(sniff(await st.readHead(key, 16))).toBe("image/jpeg");
    const url = await st.signedUrl(key, "image/jpeg"), full = await fetch(url); expect(full.status).toBe(200); expect(new Uint8Array(await full.arrayBuffer())).toEqual(bytes);
    const part = await fetch(url, { headers: { Range: "bytes=0-9" } }); expect(part.status).toBe(206); expect((await part.arrayBuffer()).byteLength).toBe(10);
    await st.delete(key); expect(await st.head(key)).toBeNull();
  });
  it("signs uploads to expire in 15 minutes and to bind the file type, and downloads to expire in an hour", async () => {
    // The fake server does not enforce signatures (real S3 and R2 do), so this checks what our code controls: what goes into the signed link.
    const up = new URL((await st.createUpload(key, "image/jpeg", 1_000_000)).url), dl = new URL(await st.signedUrl(key, "image/jpeg"));
    expect(up.searchParams.get("X-Amz-Expires")).toBe("900"); expect(up.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type"); expect(up.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(dl.searchParams.get("X-Amz-Expires")).toBe("3600"); expect(dl.searchParams.get("response-content-type")).toBe("image/jpeg"); expect(dl.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(up.href).not.toContain("S3RVER" + "S3RVER"); expect(up.href).not.toContain("secret");
  });
});
