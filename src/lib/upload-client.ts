// Browser-only. Shrinks photos on the phone, uploads files straight to storage with progress, retries dropped connections, then asks the server to verify.
import { LIMITS, inferType, isConvertibleImage, kindOf, prettySize } from "./media";
export class UploadError extends Error { constructor(message: string, public retryable = false) { super(message); } }
export type Status = "waiting" | "preparing" | "uploading" | "finishing" | "done" | "failed";
const MAX_DIM = 1600, QUALITY = 0.82; // ~200-400 KB per photo; also removes the GPS location phones embed in photos

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try { const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions); return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }; } catch { /* older browsers: use an <img> instead */ }
  const url = URL.createObjectURL(file), img = new Image(); img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new UploadError("This photo couldn’t be read. Try a JPEG or PNG."); }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}
/** Any photo the phone can show (including iPhone HEIC) becomes a JPEG of at most 1600 px. */
export async function prepareImage(file: File): Promise<Blob> {
  const d = await decode(file);
  try {
    const scale = Math.min(1, MAX_DIM / Math.max(d.width, d.height)), w = Math.max(1, Math.round(d.width * scale)), h = Math.max(1, Math.round(d.height * scale)), c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d"); if (!ctx) throw new UploadError("This phone couldn’t prepare the photo. Try again or use a smaller photo.");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(d.source, 0, 0, w, h);
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, "image/jpeg", QUALITY)); if (!blob) throw new UploadError("This phone couldn’t prepare the photo. Try again."); return blob;
  } finally { d.close(); }
}
function putWithProgress(t: { url: string; method: string; headers: Record<string, string> }, blob: Blob, onProgress: (f: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open(t.method, t.url); for (const [k, v] of Object.entries(t.headers)) x.setRequestHeader(k, v); x.timeout = 20 * 60 * 1000;
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(x.status >= 500 ? new UploadError("The storage service had a problem. Trying again…", true) : new UploadError("Storage refused the upload (the link may have expired). Please try again.")));
    x.onerror = () => reject(new UploadError("The connection dropped during the upload. If this keeps happening, ask your administrator to check the storage settings (CORS).", true));
    x.ontimeout = () => reject(new UploadError("The upload took too long. Try again on a stronger connection.", true)); x.send(blob);
  });
}
async function post(url: string, body: unknown) {
  let res: Response; try { res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); } catch { throw new UploadError("No connection. Check your internet and try again."); }
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new UploadError(j.error ?? "Something went wrong. Please try again."); return j;
}
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> { for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (!(e instanceof UploadError && e.retryable) || i >= tries) throw e; await new Promise(r => setTimeout(r, 1000 * i * i)); } } }

export async function uploadFile(propertyId: string, file: File, on: (s: Status, fraction?: number) => void): Promise<void> {
  const original = inferType(file.name, file.type); let blob: Blob = file, type = original;
  if (kindOf(original) === "VIDEO") { if (file.size > LIMITS.VIDEO.maxBytes) throw new UploadError(`That video is ${prettySize(file.size)}; the limit is 150 MB. Record at a lower quality or trim it.`); }
  else if (isConvertibleImage(original)) {
    on("preparing");
    try { blob = await prepareImage(file); type = "image/jpeg"; } catch (e) { if (!(kindOf(original) === "IMAGE" && file.size <= LIMITS.IMAGE.maxBytes)) throw e instanceof UploadError ? e : new UploadError("This photo couldn’t be read. Try a JPEG or PNG."); } // a JPEG/PNG/WebP we couldn't shrink is still uploaded as it is
  } else throw new UploadError("That file type isn’t supported. Use photos (JPEG, PNG, WebP or iPhone HEIC) or videos (MP4, MOV or WebM).");
  const init = await post("/api/media/init", { propertyId, type, size: blob.size });
  on("uploading", 0); await withRetry(() => putWithProgress(init.upload, blob, f => on("uploading", f)));
  on("finishing"); await post("/api/media/complete", { mediaId: init.mediaId });
}
