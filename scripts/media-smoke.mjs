// End-to-end test of photos and videos over HTTP. Usage: BASE=... EMAIL=... PASSWORD=... EMP_EMAIL=... EMP_PASSWORD=... [FIX=tests/fixtures] [MODE=off] node scripts/media-smoke.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
const BASE = process.env.BASE, FIX = process.env.FIX ?? "tests/fixtures", OFF = process.env.MODE === "off";
let jar = "", failed = 0;
const check = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  → " + extra}`); if (!cond) failed++; };
const dec = s => s.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const fx = n => readFileSync(join(FIX, n));
async function get(path, cookie = jar) { const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" }); return { status: r.status, loc: r.headers.get("location") ?? "", html: (await r.text()).replace(/<!-- -->/g, "").replace(/&amp;/g, "&") }; }
function formIn(html, marker, within) {
  if (within) html = html.split(/<div class="card flat"|<details|<figure|<video/).find(x => x.includes(within)) ?? "";
  const f = html.split("<form").slice(1).find(x => x.split("</form>")[0].includes(`name="${marker}"`)); if (!f) throw new Error("form not found: " + marker + (within ? " within " + within : ""));
  const body = f.split("</form>")[0], hidden = [...body.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(m => [/name="([^"]*)"/.exec(m[0])?.[1], dec(/value="([^"]*)"/.exec(m[0])?.[1] ?? "")]);
  return { hidden, firstOpt: name => dec(new RegExp(`name="${name}"[^>]*>\\s*<option value="([^"]*)"`).exec(body)?.[1] ?? "") };
}
async function submit(page, marker, fields = {}, within) {
  const { html } = await get(page), { hidden } = formIn(html, marker, within), fd = new FormData();
  for (const [k, v] of hidden) fd.append(k, v); for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(BASE + page, { method: "POST", body: fd, headers: { cookie: jar, origin: BASE }, redirect: "manual" });
  const sc = r.headers.getSetCookie?.() ?? []; if (sc.length) jar = sc.map(c => c.split(";")[0]).filter(c => !c.endsWith("=")).join("; ");
  return { status: r.status, loc: decodeURIComponent(r.headers.get("location") ?? "") };
}
const api = async (path, body, o = {}) => { const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", cookie: o.cookie ?? jar, origin: o.origin ?? BASE }, body: JSON.stringify(body), redirect: "manual" }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
const abs = u => (u.startsWith("http") ? u : BASE + u);
async function upload(flat, file, o = {}) {
  const bytes = o.bytes ?? fx(file), init = await api("/api/media/init", { propertyId: flat, type: o.type, size: o.declaredSize ?? bytes.length }, o);
  if (init.status !== 200) return { init };
  const put = await fetch(abs(init.json.upload.url), { method: "PUT", headers: init.json.upload.headers, body: bytes });
  return { init, put, done: await api("/api/media/complete", { mediaId: init.json.mediaId }, o) };
}
const loginAs = async (email, password) => { const { html } = await get("/login", ""); const fd = new FormData(); for (const m of html.split("<form")[1].split("</form>")[0].matchAll(/<input[^>]*type="hidden"[^>]*>/g)) fd.append(/name="([^"]*)"/.exec(m[0])[1], dec(/value="([^"]*)"/.exec(m[0])?.[1] ?? "")); fd.append("email", email); fd.append("password", password);
  const r = await fetch(BASE + "/login", { method: "POST", body: fd, headers: { origin: BASE }, redirect: "manual" }); return (r.headers.getSetCookie?.() ?? []).map(c => c.split(";")[0]).join("; "); };

jar = await loginAs(process.env.EMAIL, process.env.PASSWORD); check("admin signs in", jar.includes("broker_session"));
let page = (await get("/setup")).html, f = formIn(page, "pincode");
await submit("/setup", "pincode", { subAreaId: f.firstOpt("subAreaId"), name: "Media Court", address: "Plot 5, Wagholi, Pune", pincode: "412207" });
page = (await get("/flats/new")).html; const g = formIn(page, "flatNumber");
const mkFlat = async n => { const fd = new FormData(); for (const [k, v] of Object.entries({ societyId: g.firstOpt("societyId"), buildingId: g.firstOpt("buildingId"), flatNumber: n, floor: "2", bhk: "2BHK", ownerName: "Amit Sharma", ownerMobile: "9876501234", state: "VACANT_NOW", rent: "20000" })) fd.append(k, v);
  const r = await fetch(BASE + "/api/flats", { method: "POST", body: fd, headers: { cookie: jar, origin: BASE } }); return { status: r.status, json: await r.json() }; };
let r = await mkFlat("201"); const flat = r.json.id; check("a flat is created through the JSON route used by the photo uploader", r.status === 200 && !!flat && /^PR-\d{6}$/.test(r.json.code), JSON.stringify(r));
r = await mkFlat("201"); check("a duplicate flat is refused there too, with a clear message", r.status === 409 || r.status === 400 ? r.json.error?.includes("already exists") : false, JSON.stringify(r));

if (OFF) {
  const x = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }); check("with no storage configured, uploads say so", x.status === 503 && x.json.error.includes("storage isn’t set up"), JSON.stringify(x));
  const p = await get(`/flats/${flat}`); check("and the flat page explains it instead of showing a broken uploader", p.html.includes("File storage isn’t set up") && !p.html.includes("Add photos or videos"));
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed"); process.exit(failed ? 1 : 0);
}

const stale = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }, { cookie: "broker_session=not-a-real-session" }); check("a made-up session is refused", stale.status === 401, stale.status);
const none = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }, { cookie: "" }); check("no session at all is refused", none.status === 307 || none.status === 401, none.status);
const cross = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }, { origin: "https://evil.example" }); check("a request from another website is refused", cross.status === 403, cross.status);

const files = [["photo.jpg", "image/jpeg"], ["photo.png", "image/png"], ["photo.webp", "image/webp"], ["tour.mp4", "video/mp4"], ["tour.mov", "video/quicktime"], ["tour.webm", "video/webm"]];
for (const [file, type] of files) { const u = await upload(flat, file, { type }); check(`${file}: reserved, uploaded to storage, verified`, u.init.status === 200 && u.put?.status === 200 && u.done?.status === 200 && u.done.json.ok === true, JSON.stringify([u.init.status, u.put?.status, u.done?.status, u.done?.json])); }
page = (await get(`/flats/${flat}`)).html;
const imgs = [...page.matchAll(/<img[^>]*?src="([^"]+)"[^>]*alt="Photo of the flat"|<img[^>]*alt="Photo of the flat"[^>]*?src="([^"]+)"/g)].map(m => m[1] ?? m[2]), vids = [...page.matchAll(/<video[^>]*?src="([^"]+)"/g)].map(m => m[1]);
check("the flat page shows 3 photos, 3 videos and the cover badge", imgs.length === 3 && vids.length === 3 && page.includes("Cover photo"), `${imgs.length} imgs ${vids.length} vids`);
check("videos play inline on iPhone (playsinline, controls, metadata only)", /<video[^>]*playsinline/i.test(page) && /<video[^>]*controls/.test(page) && /<video[^>]*preload="metadata"/.test(page));
const full = await fetch(abs(imgs[0])); const body = Buffer.from(await full.arrayBuffer()); check("the cover photo downloads through its signed link, byte for byte", full.status === 200 && full.headers.get("content-type") === "image/jpeg" && body.equals(fx("photo.jpg")), `${full.status} ${full.headers.get("content-type")}`);
const part = await fetch(abs(vids[0]), { headers: { Range: "bytes=0-9" } }); check("video supports partial download (needed for playback and seeking on iPhone)", part.status === 206 && /^bytes 0-9\//.test(part.headers.get("content-range") ?? "") && (await part.arrayBuffer()).byteLength === 10, `${part.status} ${part.headers.get("content-range")}`);
if (!imgs[0].startsWith("http")) {
  const t = new URL(abs(imgs[0])); t.searchParams.set("sig", t.searchParams.get("sig").slice(0, -1) + (t.searchParams.get("sig").endsWith("A") ? "B" : "A")); check("a tampered link is refused", (await fetch(t)).status === 403);
  const k = new URL(abs(imgs[0])); k.searchParams.set("key", k.searchParams.get("key").replace(/\.jpg$/, ".png")); check("a link with a changed file name is refused", (await fetch(k)).status === 403);
  const bad = await fetch(abs(vids[0]), { headers: { Range: "bytes=999999999-" } }); check("an impossible range is answered with 416", bad.status === 416, bad.status);
  const initX = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }); const putUrl = abs(initX.json.upload.url);
  const wrongType = await fetch(putUrl, { method: "PUT", headers: { "Content-Type": "image/png" }, body: fx("photo.jpg") }); check("uploading with a different type than reserved is refused", wrongType.status === 400, wrongType.status);
  const viaGet = new URL(putUrl); const asGet = await fetch(viaGet); check("an upload link cannot be used to download", asGet.status === 403, asGet.status);
  const toBig = await fetch(putUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: Buffer.alloc(16 * 1024 * 1024) }); check("an upload larger than the reserved limit is refused", toBig.status === 400, toBig.status);
}
let u = await upload(flat, "fake.jpg", { type: "image/jpeg" }); check("text renamed to .jpg is rejected as not a real photo", u.done?.status === 400 && u.done.json.error.includes("valid photo or video"), JSON.stringify(u.done));
u = await upload(flat, "photo.jpg", { type: "image/jpeg", declaredSize: 5 }); check("an upload that doesn't match its declared size is rejected", u.done?.status === 400 && u.done.json.error.includes("incomplete"), JSON.stringify(u.done));
u = await upload(flat, "photo.jpg", { type: "video/mp4" }); check("a photo declared as a video is rejected", u.done?.status === 400, JSON.stringify(u.done));
const none2 = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 100 }); const noUpload = await api("/api/media/complete", { mediaId: none2.json.mediaId }); check("confirming an upload that never arrived is reported", noUpload.status === 409 && noUpload.json.error.includes("didn’t arrive"), JSON.stringify(noUpload));
for (const [type, label] of [["image/svg+xml", "SVG"], ["image/gif", "GIF"], ["application/pdf", "PDF"], ["text/html", "HTML"]]) { const x = await api("/api/media/init", { propertyId: flat, type, size: 100 }); check(`${label} is not accepted`, x.status === 400 && x.json.error.includes("isn’t supported"), JSON.stringify(x)); }
let x = await api("/api/media/init", { propertyId: flat, type: "image/jpeg", size: 16 * 1024 * 1024 }); check("a 16 MB photo is refused", x.status === 400 && x.json.error.includes("too large"), JSON.stringify(x));
x = await api("/api/media/init", { propertyId: "00000000-0000-4000-8000-000000000000", type: "image/jpeg", size: 100 }); check("an unknown flat is refused", x.status === 404, x.status);
x = await api("/api/media/init", { propertyId: "../../etc", type: "image/jpeg", size: 100 }); check("a malformed flat id is refused", x.status === 404, x.status);

const big = Buffer.concat([fx("tour.mp4"), Buffer.alloc(40 * 1024 * 1024 - fx("tour.mp4").length)]);
const flat2 = (await mkFlat("202")).json.id; u = await upload(flat2, "x", { type: "video/mp4", bytes: big });
check("a 40 MB video uploads in full (nothing cut off at 10 MB)", u.put?.status === 200 && u.done?.status === 200, JSON.stringify([u.init?.status, u.put?.status, u.done?.status, u.done?.json]));
const p2 = (await get(`/flats/${flat2}`)).html, v2 = /<video[^>]*?src="([^"]+)"/.exec(p2)?.[1]; const tail = await fetch(abs(v2), { headers: { Range: `bytes=${big.length - 10}-` } });
check("and its last bytes can be read (seeking works on large files)", tail.status === 206 && (await tail.arrayBuffer()).byteLength === 10, tail.status);

const flat3 = (await mkFlat("203")).json.id; let ok = 0, last; for (let i = 0; i < 7; i++) { last = await api("/api/media/init", { propertyId: flat3, type: "video/mp4", size: 1000 }); if (last.status === 200) ok++; }
check("a flat holds at most 6 videos", ok === 6 && last.status === 409 && last.json.error.includes("limit"), `${ok} ok, last ${last.status}`);

page = (await get(`/flats/${flat}`)).html; const firstSrcBefore = imgs[0];
r = await submit(`/flats/${flat}`, "makeCover", {}, "Make cover"); check("another photo is made the cover", r.loc.includes("Cover photo changed"), r.loc);
const after = (await get(`/flats/${flat}`)).html, imgsAfter = [...after.matchAll(/<img[^>]*?src="([^"]+)"[^>]*alt="Photo of the flat"|<img[^>]*alt="Photo of the flat"[^>]*?src="([^"]+)"/g)].map(m => m[1] ?? m[2]);
check("it now comes first", imgsAfter.length === 3 && imgsAfter[0] !== firstSrcBefore && (after.match(/<span class="badge green">Cover photo<\/span>/g) ?? []).length === 1, `imgs=${imgsAfter.length} sameFirst=${imgsAfter[0] === firstSrcBefore} coverBadges=${(after.match(/<span class="badge green">Cover photo<\/span>/g) ?? []).length}`);
const delVid = vids[0]; r = await submit(`/flats/${flat}`, "confirmDelete", {}, "Video ·"); check("a video is deleted", r.loc.includes("Deleted"), r.loc);
const after2 = (await get(`/flats/${flat}`)).html; check("the flat shows 2 videos", [...after2.matchAll(/<video/g)].length === 2);
check("the deleted file is really gone from storage", (await fetch(abs(delVid))).status === 404, (await fetch(abs(delVid))).status);
r = await submit(`/flats/${flat}`, "confirmDelete", {}, "Make cover"); check("a photo is deleted", r.loc.includes("Deleted"), r.loc);

const list = (await get("/flats")).html; check("the flats list shows the cover photo on the flat's card", /<img[^>]*class="cover"/.test(list) || /<img[^>]*src="[^"]+"[^>]*class="cover"/.test(list) || list.includes('class="cover"'));
const sec = await fetch(BASE + "/api/cron/daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }); const job = await sec.json(); check("the daily job also tidies up storage", sec.status === 200 && job.media && typeof job.media.purged === "number", JSON.stringify(job));
const man = await fetch(BASE + "/manifest.webmanifest"); const mj = await man.json().catch(() => ({})); check("the app can be added to the home screen (manifest and icons load without signing in)", man.status === 200 && mj.display === "standalone" && (await fetch(BASE + "/icons/icon-192.png")).status === 200 && (await fetch(BASE + "/icons/apple-touch-icon.png")).status === 200, man.status);
check("pages tell phones how to fit the screen (viewport, notch, home-screen title)", /viewport[^>]*width=device-width/.test(page) && page.includes("viewport-fit=cover") && page.includes("apple-mobile-web-app-capable") && page.includes("apple-touch-icon"), JSON.stringify({ vp: /<meta name="viewport"[^>]*>/.exec(page)?.[0], apple: page.includes("apple-mobile-web-app-capable"), icon: page.includes("apple-touch-icon") }));

const emp = await loginAs(process.env.EMP_EMAIL, process.env.EMP_PASSWORD); u = await upload(flat2, "photo.jpg", { type: "image/jpeg", cookie: emp }); check("an Employee can add photos", u.done?.status === 200, JSON.stringify(u.done));
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed"); process.exit(failed ? 1 : 0);
