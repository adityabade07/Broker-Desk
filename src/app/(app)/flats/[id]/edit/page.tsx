import { notFound } from "next/navigation";
import Link from "next/link";
import { pool } from "@/db/pool";
import { loadPropertyRows, loadFlatExtras } from "@/db/queries";
import { BHK } from "@/lib/property";
import { requireUser } from "@/lib/server";
import { updateFlatAction } from "../../../../actions";
import { Notice, flatLabel } from "@/components/ui";
export default async function EditFlat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireUser("inventory:write"); const { id } = await params, { error } = await searchParams; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = (await loadPropertyRows(pool, id))[0]; if (!p) notFound(); const x = (await loadFlatExtras(pool, id)).property;
  return <div className="stack"><div><h1>Edit flat</h1><p className="muted">{flatLabel(p)}</p></div><Notice error={error} />
    <form className="card form" action={updateFlatAction}><input type="hidden" name="id" value={id} />
      <div><label htmlFor="fn">Flat number</label><input id="fn" name="flatNumber" defaultValue={x.flat_number} required maxLength={20} /></div><div><label htmlFor="fl">Floor</label><input id="fl" name="floor" type="number" min={0} max={150} defaultValue={x.floor} required /></div>
      <div><label htmlFor="bhk">Type</label><select id="bhk" name="bhk" defaultValue={x.bhk}>{BHK.map(b => <option key={b}>{b}</option>)}</select></div><div><label htmlFor="fu">Furnishing</label><select id="fu" name="furnishing" defaultValue={x.furnishing ?? ""}><option value="">Not specified</option><option value="UNFURNISHED">Unfurnished</option><option value="SEMI_FURNISHED">Semi-furnished</option><option value="FULLY_FURNISHED">Fully furnished</option></select></div>
      <div><label htmlFor="ca">Carpet area (sq ft)</label><input id="ca" name="carpetSqft" type="number" min={1} defaultValue={x.carpet_sqft ?? ""} /></div><div><label htmlFor="ba">Built-up area (sq ft)</label><input id="ba" name="builtUpSqft" type="number" min={1} defaultValue={x.built_up_sqft ?? ""} /></div>
      <div><label htmlFor="pk">Parking</label><input id="pk" name="parking" defaultValue={x.parking ?? ""} /></div><div><label htmlFor="am">Amenities (comma separated)</label><input id="am" name="amenities" defaultValue={(x.amenities ?? []).join(", ")} /></div>
      <div className="full"><label htmlFor="nt">Notes (only you see these)</label><textarea id="nt" name="notes" defaultValue={x.broker_notes ?? ""} /></div>
      <div className="full"><label><input type="checkbox" name="unavailable" defaultChecked={x.is_not_available} style={{ width: "auto", minHeight: 0 }} /> Not available (hide from available lists regardless of listings)</label></div>
      <div className="full row"><button className="btn primary" type="submit">Save changes</button><Link className="btn" href={`/flats/${id}`}>Cancel</Link></div></form></div>;
}
