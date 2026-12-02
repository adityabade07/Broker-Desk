import { notFound } from "next/navigation";
import { pool } from "@/db/pool";
import { loadOwner, loadPropertyRows, loadFollowUps } from "@/db/queries";
import { can } from "@/lib/policy";
import { requireUser } from "@/lib/server";
import { updateOwnerAction } from "../../../actions";
import { Contact, FlatCard, Notice, fmtDateTime, flatLabel } from "@/components/ui";
import Link from "next/link";
import { ContactLogForm, FollowUpForm, FollowUpList } from "@/components/forms";
export default async function Owner({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { actor } = await requireUser("contact:read"), { id } = await params, { error, ok } = await searchParams; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await loadOwner(pool, id); if (!d) notFound();
  const [all, fus] = await Promise.all([loadPropertyRows(pool), loadFollowUps(pool, { ownerId: id })]), props = all.filter(p => d.propertyIds.includes(p.id)), prevProps = all.filter(p => d.previousIds.includes(p.id)), o = d.owner, back = `/owners/${id}`, edit = can(actor, "inventory:write");
  return <div className="stack"><div><h1>{o.full_name}</h1><p className="muted">{props.length} flat{props.length === 1 ? "" : "s"}{o.preferred_contact ? ` · prefers ${o.preferred_contact.toLowerCase()}` : ""}</p></div><Notice error={error} ok={ok} />
    <div className="card"><Contact name="Primary mobile" mobile={o.mobile} role="Owner" />{o.alt_mobile && <Contact name="Alternate mobile" mobile={o.alt_mobile} role="Owner" />}{o.whatsapp && <Contact name="WhatsApp number" mobile={o.whatsapp} role="Owner" />}
      <dl>{o.email && <><dt>Email</dt><dd>{o.email}</dd></>}{o.address && <><dt>Address</dt><dd>{o.address}</dd></>}{o.notes && <><dt>Notes</dt><dd>{o.notes}</dd></>}</dl></div>
    <h2>Flats</h2><div className="grid2">{props.map(p => <FlatCard key={p.id} p={p} contacts={false} />)}</div>
    {prevProps.length > 0 && <div className="card"><h2>Previously owned</h2>{prevProps.map(p => <p key={p.id}><Link href={`/flats/${p.id}`}>{flatLabel(p)}</Link></p>)}</div>}
    {fus.length > 0 && <><h2>Pending follow-ups</h2><FollowUpList items={fus} returnTo={back} /></>}
    <div className="grid2"><div className="card"><FollowUpForm ownerId={id} returnTo={back} /></div><div className="card"><ContactLogForm ownerId={id} returnTo={back} /></div></div>
    <div className="card"><h2>Contact history</h2>{d.history.length ? d.history.map((h, i) => <p key={i}><strong>{h.channel.toLowerCase()}</strong> <small>{fmtDateTime(h.created_at)} · {h.by}</small>{h.note && <><br />{h.note}</>}</p>) : <p className="muted">No contacts logged yet.</p>}</div>
    {edit && <form className="card form" action={updateOwnerAction}><h2 className="full">Edit details</h2><input type="hidden" name="id" value={id} />
      <div><label htmlFor="fnm">Full name</label><input id="fnm" name="fullName" defaultValue={o.full_name} required /></div><div><label htmlFor="pm">Primary mobile</label><input id="pm" name="mobile" type="tel" defaultValue={o.mobile.replace("+91", "")} required /></div>
      <div><label htmlFor="am">Alternate mobile</label><input id="am" name="altMobile" type="tel" defaultValue={o.alt_mobile ?? ""} /></div><div><label htmlFor="wa">WhatsApp number</label><input id="wa" name="whatsapp" type="tel" defaultValue={o.whatsapp ?? ""} /></div>
      <div><label htmlFor="em">Email</label><input id="em" name="email" type="email" defaultValue={o.email ?? ""} /></div><div><label htmlFor="pc">Preferred contact</label><select id="pc" name="preferredContact" defaultValue={o.preferred_contact ?? ""}><option value="">No preference</option><option value="CALL">Call</option><option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option></select></div>
      <div className="full"><label htmlFor="ad">Correspondence address</label><input id="ad" name="address" defaultValue={o.address ?? ""} /></div><div className="full"><label htmlFor="no">Notes</label><textarea id="no" name="notes" defaultValue={o.notes ?? ""} /></div><div className="full"><button className="btn primary" type="submit">Save</button></div></form>}</div>;
}
