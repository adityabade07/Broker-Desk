import { Readable } from "node:stream";
import { getStorage, LocalStorage } from "@/lib/storage";
import { verify } from "@/lib/signing";
import { MediaError, kindOf } from "@/lib/media";
import { jsonError, json } from "@/lib/api";
// Upload and download endpoint for the "local disk" storage option. Authorised by the signed link alone (deliberately outside the middleware: Next.js cuts bodies over 10 MB there).
export const dynamic = "force-dynamic";
function local(req: Request) {
  const st = getStorage(); if (!(st instanceof LocalStorage)) throw new MediaError("NOT_FOUND");
  const p = verify(new URL(req.url).searchParams, st.secret); if (!p || !kindOf(p.type)) throw new MediaError("BAD_LINK"); return { st, p };
}
export async function PUT(req: Request) {
  try {
    const { st, p } = local(req); if (p.op !== "put") throw new MediaError("BAD_LINK"); const max = Number(p.max);
    if (req.headers.get("content-type") !== p.type) throw new MediaError("BAD_TYPE");
    const declared = Number(req.headers.get("content-length")); if (declared > max) throw new MediaError("TOO_LARGE");
    await st.put(p.key, req.body as unknown as AsyncIterable<Uint8Array> | null, max); return json({ ok: true });
  } catch (e) { return jsonError(e); }
}
export async function GET(req: Request) {
  try {
    const { st, p } = local(req); if (p.op !== "get") throw new MediaError("BAD_LINK");
    const head = await st.head(p.key); if (!head) throw new MediaError("NOT_FOUND"); const size = head.size;
    const base = { "Content-Type": p.type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "Content-Disposition": "inline" } as Record<string, string>, range = req.headers.get("range");
    if (!range) { const { stream } = await st.open(p.key); return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers: { ...base, "Content-Length": String(size) } }); }
    const m = /^bytes=(\d*)-(\d*)$/.exec(range); let start = 0, end = size - 1;
    if (m && (m[1] !== "" || m[2] !== "")) { if (m[1] === "") { start = Math.max(0, size - Number(m[2])); } else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); } }
    if (!m || (m[1] === "" && m[2] === "") || start > end || start >= size) return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
    const { stream } = await st.open(p.key, start, end); return new Response(Readable.toWeb(stream) as ReadableStream, { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  } catch (e) { return jsonError(e); }
}
