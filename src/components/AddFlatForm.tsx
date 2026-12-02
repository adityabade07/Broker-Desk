"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { uploadFile } from "@/lib/upload-client";
import { UploadList, type Item } from "./UploadProgress";
import { prettySize } from "@/lib/media";
import { BHK } from "@/lib/property";
type H = { id: string; name: string; subArea: string; buildings: { id: string; name: string; wings: { id: string; name: string }[] }[] }[];
export default function AddFlatForm({ hierarchy, action }: { hierarchy: H; action: (fd: FormData) => void | Promise<void> }) {
  const [soc, setSoc] = useState(hierarchy[0]?.id ?? ""), s = hierarchy.find(x => x.id === soc), [bld, setBld] = useState(s?.buildings[0]?.id ?? ""), [state, setState] = useState("VACANT_NOW");
  const b = s?.buildings.find(x => x.id === bld);
  const router = useRouter(), [files, setFiles] = useState<File[]>([]), [phase, setPhase] = useState<"idle" | "creating" | "uploading" | "failed">("idle"), [err, setErr] = useState(""), [items, setItems] = useState<Item[]>([]), [newId, setNewId] = useState("");
  const patch = (id: string, p: Partial<Item>) => setItems(xs => xs.map(x => (x.id === id ? { ...x, ...p } : x)));
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (!files.length || phase !== "idle") return; // no files: the normal form submit runs
    e.preventDefault(); const form = e.currentTarget; setErr(""); setPhase("creating");
    let id = ""; try { const r = await fetch("/api/flats", { method: "POST", body: new FormData(form) }), j = await r.json().catch(() => ({})); if (!r.ok) { setErr(j.error ?? "Something went wrong. Please try again."); setPhase("idle"); return; } id = j.id; } catch { setErr("No connection. Check your internet and try again."); setPhase("idle"); return; }
    setNewId(id); const list: Item[] = files.map((file, i) => ({ id: `f${i}`, file, status: "waiting", progress: 0 })); setItems(list); setPhase("uploading"); let failed = 0;
    for (const it of list) { try { await uploadFile(id, it.file, (status, f) => patch(it.id, { status, progress: f ?? 0 })); patch(it.id, { status: "done", progress: 1 }); } catch (x: any) { failed++; patch(it.id, { status: "failed", error: x?.message ?? "Upload failed" }); } }
    if (!failed) router.push(`/flats/${id}?ok=${encodeURIComponent(`Flat added with ${files.length} file${files.length === 1 ? "" : "s"}`)}`); else setPhase("failed");
  }
  const pickSociety = (id: string) => { setSoc(id); setBld(hierarchy.find(x => x.id === id)?.buildings[0]?.id ?? ""); };
  return <form className="stack" action={action} onSubmit={onSubmit}>
    <fieldset><legend>Where is it?</legend><div className="form">
      <div><label htmlFor="soc">Society</label><select id="soc" name="societyId" value={soc} onChange={e => pickSociety(e.target.value)} required>{hierarchy.map(h => <option key={h.id} value={h.id}>{h.name} ({h.subArea})</option>)}</select></div>
      <div><label htmlFor="bld">Building / block</label><select id="bld" name="buildingId" value={bld} onChange={e => setBld(e.target.value)} required>{s?.buildings.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div><label htmlFor="wing">Wing</label><select id="wing" name="wingId" key={bld}><option value="">No wing</option>{b?.wings.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div></div></fieldset>
    <fieldset><legend>The flat</legend><div className="form">
      <div><label htmlFor="fn">Flat number</label><input id="fn" name="flatNumber" required maxLength={20} /></div><div><label htmlFor="fl">Floor</label><input id="fl" name="floor" type="number" min={0} max={150} required inputMode="numeric" /></div>
      <div><label htmlFor="bhk">Type</label><select id="bhk" name="bhk" defaultValue="2BHK">{BHK.map(x => <option key={x}>{x}</option>)}</select></div><div><label htmlFor="ca">Carpet area (sq ft)</label><input id="ca" name="carpetSqft" type="number" min={1} inputMode="numeric" /></div>
      <div><label htmlFor="fu">Furnishing</label><select id="fu" name="furnishing" defaultValue=""><option value="">Not specified</option><option value="UNFURNISHED">Unfurnished</option><option value="SEMI_FURNISHED">Semi-furnished</option><option value="FULLY_FURNISHED">Fully furnished</option></select></div>
      <div className="full"><label htmlFor="nt">Notes (only you see these)</label><textarea id="nt" name="notes" /></div></div></fieldset>
    <fieldset><legend>Owner</legend><div className="form"><div><label htmlFor="on">Owner name</label><input id="on" name="ownerName" required /></div>
      <div><label htmlFor="om">Owner mobile</label><input id="om" name="ownerMobile" type="tel" inputMode="tel" required placeholder="98765 43210" /></div><p className="full muted">An owner with the same mobile number is reused, never duplicated.</p></div></fieldset>
    <fieldset><legend>Is it vacant?</legend><div className="form">
      <div className="full"><label htmlFor="st">Status</label><select id="st" name="state" value={state} onChange={e => setState(e.target.value)}><option value="VACANT_NOW">Vacant now</option><option value="VACANT_FROM">Will be vacant from a date</option><option value="OCCUPIED">Occupied by a tenant</option></select></div>
      {state === "VACANT_FROM" && <div><label htmlFor="d">Vacant from</label><input id="d" name="date" type="date" required /></div>}
      {state === "OCCUPIED" && <div><label htmlFor="d">Tenant leaving on (if known)</label><input id="d" name="date" type="date" /></div>}
      {state !== "OCCUPIED" && <><div><label htmlFor="r">Expected rent (₹/month)</label><input id="r" name="rent" type="number" min={1} inputMode="numeric" /></div><div><label htmlFor="dp">Security deposit (₹)</label><input id="dp" name="deposit" type="number" min={0} inputMode="numeric" /></div>
        <div><label htmlFor="sp">Sale price (₹)</label><input id="sp" name="salePrice" type="number" min={1} inputMode="numeric" /></div><p className="full muted">Enter a rent, a sale price, or both. An estimate is fine; you can change it later.</p></>}
      {state !== "VACANT_NOW" && <><p className="full"><strong>Current tenant</strong> <small>{state === "VACANT_FROM" ? "(optional)" : "(required)"}</small></p>
        <div><label htmlFor="tn">Tenant name</label><input id="tn" name="tenantName" required={state === "OCCUPIED"} /></div><div><label htmlFor="tm">Tenant mobile</label><input id="tm" name="tenantMobile" type="tel" inputMode="tel" required={state === "OCCUPIED"} /></div>
        <div><label htmlFor="tr">Tenant’s monthly rent (₹)</label><input id="tr" name="tenantRent" type="number" min={1} inputMode="numeric" required={state === "OCCUPIED"} /></div><div><label htmlFor="ti">Moved in on (if known)</label><input id="ti" name="tenantMoveIn" type="date" /></div></>}</div></fieldset>
    <fieldset><legend>Photos and videos (optional)</legend><div className="stack">
      <label className="btn">Choose photos or videos<input className="vh" type="file" multiple accept="image/*,video/*" disabled={phase !== "idle"} onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ""; setFiles(x => [...x, ...f]); }} /></label>
      <small className="muted">They upload right after the flat is saved. Photos are resized on your phone; videos up to 150 MB.</small>
      {phase === "idle" && files.map((f, i) => <div className="row between" key={i}><span style={{ overflowWrap: "anywhere" }}>{f.name} <small className="muted">{prettySize(f.size)}</small></span><button type="button" className="btn sm" onClick={() => setFiles(x => x.filter((_, k) => k !== i))}>Remove</button></div>)}
      {items.length > 0 && <UploadList items={items} />}</div></fieldset>
    {err && <div className="notice err" role="alert">{err}</div>}
    {phase === "failed" && <div className="notice err" role="alert">The flat was saved, but some files didn’t upload. <a href={`/flats/${newId}`}>Open the flat</a> to try them again.</div>}
    <button className="btn primary" type="submit" disabled={phase !== "idle"}>{phase === "creating" ? "Saving flat…" : phase === "uploading" ? "Uploading files…" : "Save flat"}</button></form>;
}
