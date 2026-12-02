import { prettySize } from "@/lib/media";
import type { Status } from "@/lib/upload-client";
export interface Item { id: string; file: File; status: Status; progress: number; error?: string }
const LABEL: Record<Status, string> = { waiting: "Waiting", preparing: "Preparing photo…", uploading: "Uploading", finishing: "Checking file…", done: "Done", failed: "Failed" };
export function UploadList({ items, onRetry }: { items: Item[]; onRetry?: (i: Item) => void }) {
  return <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: ".5rem" }}>{items.map(i => <li key={i.id} className="card" style={{ padding: ".6rem .8rem" }}>
    <div className="row between"><span style={{ overflowWrap: "anywhere" }}>{i.file.name} <small className="muted">{prettySize(i.file.size)}</small></span><span className={`badge ${i.status === "done" ? "green" : i.status === "failed" ? "red" : "slate"}`}>{LABEL[i.status]}{i.status === "uploading" ? ` ${Math.round(i.progress * 100)}%` : ""}</span></div>
    {i.status === "uploading" && <div className="bar" role="progressbar" aria-valuenow={Math.round(i.progress * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${i.progress * 100}%` }} /></div>}
    {i.status === "failed" && <div><small style={{ color: "var(--red)" }}>{i.error}</small>{onRetry && <> <button type="button" className="btn sm" onClick={() => onRetry(i)}>Try again</button></>}</div>}</li>)}</ul>;
}
