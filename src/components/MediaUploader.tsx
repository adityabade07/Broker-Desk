"use client";
import { useEffect, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { uploadFile } from "@/lib/upload-client";
import { UploadList, type Item } from "./UploadProgress";
let n = 0; const newId = () => `u${Date.now()}-${++n}`; // not crypto.randomUUID: that is unavailable on plain http (testing from a phone on your Wi-Fi)
export default function MediaUploader({ propertyId }: { propertyId: string }) {
  const router = useRouter(), [items, setItems] = useState<Item[]>([]), [busy, setBusy] = useState(false);
  const patch = (id: string, p: Partial<Item>) => setItems(xs => xs.map(x => (x.id === id ? { ...x, ...p } : x)));
  useEffect(() => { if (!busy) return; const h = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h); }, [busy]);
  async function run(list: Item[]) {
    setBusy(true);
    for (const it of list) { try { await uploadFile(propertyId, it.file, (status, f) => patch(it.id, { status, progress: f ?? 0, error: undefined })); patch(it.id, { status: "done", progress: 1 }); } catch (e: any) { patch(it.id, { status: "failed", error: e?.message ?? "Upload failed" }); } }
    setBusy(false); router.refresh();
  }
  function pick(e: ChangeEvent<HTMLInputElement>) { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (!files.length) return; const list: Item[] = files.map(file => ({ id: newId(), file, status: "waiting", progress: 0 })); setItems(x => [...x, ...list]); void run(list); }
  return <div className="stack"><div className="row">
    <label className="btn primary">Add photos or videos<input className="vh" type="file" multiple accept="image/*,video/*" onChange={pick} disabled={busy} /></label>
    <label className="btn">Take a photo<input className="vh" type="file" accept="image/*" capture="environment" onChange={pick} disabled={busy} /></label></div>
    <small className="muted">Photos are resized on your phone before uploading. Videos up to 150 MB (MP4, MOV, WebM). Keep this page open while files upload.</small>
    {items.length > 0 && <UploadList items={items} onRetry={it => { patch(it.id, { status: "waiting", error: undefined }); void run([{ ...it, status: "waiting" }]); }} />}</div>;
}
