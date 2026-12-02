import { pool } from "@/db/pool";
import { loadHierarchy, loadSubAreas, loadAreas } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { createSocietyAction, createBuildingAction, createWingAction, addAreaAction, addSubAreaAction } from "../../actions";
import { Notice } from "@/components/ui";
import Link from "next/link";
export default async function Setup({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireUser("inventory:write"); const { error, ok } = await searchParams;
  const [subs, socs, areas] = await Promise.all([loadSubAreas(pool), loadHierarchy(pool), loadAreas(pool)]);
  const buildings = socs.flatMap(s => s.buildings.map(b => ({ id: b.id, label: `${s.name} › ${b.name}` })));
  return <div className="stack"><div><h1>Societies &amp; setup</h1><p className="muted">Area → sub-area → society → building → wing → flat. Every society starts with one “Main” building; add more only if it has several.</p></div><Notice error={error} ok={ok} />
    <div className="grid2"><form className="card form" action={addAreaAction}><h2 className="full">Add area (city)</h2><div><label htmlFor="an">Area name</label><input id="an" name="name" required maxLength={80} /></div><div><label htmlFor="al">Location</label><input id="al" name="location" /></div><div className="full"><button className="btn" type="submit">Add area</button></div></form>
      <form className="card form" action={addSubAreaAction}><h2 className="full">Add sub-area</h2><div><label htmlFor="sa">Area</label><select id="sa" name="areaId" required>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div><div><label htmlFor="sn2">Sub-area name</label><input id="sn2" name="name" required maxLength={80} /></div><div className="full"><button className="btn" type="submit">Add sub-area</button></div></form></div>
    <form className="card form" action={createSocietyAction}><h2 className="full">Add society</h2>
      <div><label htmlFor="sub">Sub-area</label><select id="sub" name="subAreaId" required>{subs.map(s => <option key={s.id} value={s.id}>{s.area} › {s.name}</option>)}</select></div>
      <div><label htmlFor="sn">Society name</label><input id="sn" name="name" required maxLength={120} /></div><div className="full"><label htmlFor="ad">Full address</label><input id="ad" name="address" required /></div>
      <div><label htmlFor="pin">Pincode</label><input id="pin" name="pincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></div><div><label htmlFor="mu">Google Maps link (optional)</label><input id="mu" name="mapsUrl" type="url" /></div>
      <div><label htmlFor="cn">Society office phone</label><input id="cn" name="contactNumber" inputMode="tel" /></div><div><label htmlFor="mn">Manager / chairman</label><input id="mn" name="managerName" /></div><div><label htmlFor="mc">Manager phone</label><input id="mc" name="managerContact" inputMode="tel" /></div>
      <div className="full"><button className="btn primary" type="submit">Add society</button></div></form>
    <div className="grid2"><form className="card form" action={createBuildingAction}><h2 className="full">Add building / block</h2><div><label htmlFor="bs">Society</label><select id="bs" name="societyId" required>{socs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label htmlFor="bn">Name or number</label><input id="bn" name="name" required maxLength={60} /></div><div className="full"><button className="btn" type="submit">Add building</button></div></form>
      <form className="card form" action={createWingAction}><h2 className="full">Add wing</h2><div><label htmlFor="wb">Building</label><select id="wb" name="buildingId" required>{buildings.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
        <div><label htmlFor="wn">Wing (A, B, C…)</label><input id="wn" name="name" required maxLength={60} /></div><div className="full"><button className="btn" type="submit">Add wing</button></div></form></div>
    <div className="card"><h2>Your societies</h2>{socs.length ? socs.map(s => <p key={s.id}><strong><Link href={`/societies/${s.id}`}>{s.name}</Link></strong> <small>{s.area} › {s.subArea}</small><br /><small>{s.buildings.map(b => b.name + (b.wings.length ? ` (wings ${b.wings.map(w => w.name).join(", ")})` : "")).join(" · ")}</small></p>) : <p className="muted">None yet.</p>}</div></div>;
}
