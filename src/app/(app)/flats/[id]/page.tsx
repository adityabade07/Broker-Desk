import { notFound } from "next/navigation";
import { pool } from "@/db/pool";
import { loadPropertyRows, loadFlatExtras } from "@/db/queries";
import { futureListingDate } from "@/lib/search";
import { fmtDate } from "@/lib/vacancies";
import { formatINR } from "@/lib/property";
import { can } from "@/lib/policy";
import { istToday } from "@/lib/vacancy";
import { requireUser } from "@/lib/server";
import { changeDateAction, markVacatedAction, verifyFlatAction, updateTenantAction } from "../../../actions";
import { suggestRenewalDate } from "@/lib/followups";
import { Contact, Notice, Prices, StatusBadge, flatLabel } from "@/components/ui";
import { ContactLogForm, FollowUpForm, FollowUpList } from "@/components/forms";
import { loadFollowUps, loadListings, loadOwnerLinks } from "@/db/queries";
import FlatManage from "@/components/FlatManage";
import MediaGallery from "@/components/MediaGallery";
import MediaUploader from "@/components/MediaUploader";
import { listMedia } from "@/db/media";
import { getStorage } from "@/lib/storage";
import Link from "next/link";
import { SharePropertyWhatsApp } from "@/components/SharePropertyWhatsApp";
const FURN: Record<string, string> = { UNFURNISHED: "Unfurnished", SEMI_FURNISHED: "Semi-furnished", FULLY_FURNISHED: "Fully furnished" };
export default async function Flat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { actor, name: me } = await requireUser("inventory:read"), { id } = await params, { error, ok } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const p = (await loadPropertyRows(pool, id))[0]; if (!p) notFound();
  const x = await loadFlatExtras(pool, id), fus = await loadFollowUps(pool, { propertyId: id }), listings = await loadListings(pool, id), media = await listMedia(pool, id), storage = getStorage(), links = await loadOwnerLinks(pool, id), ownerId = p.owners[0]?.id, contacts = can(actor, "contact:read"), edit = can(actor, "inventory:write"), pending = p.tenancy || futureListingDate(p);
  const openListings = listings.filter(l => l.status !== "CLOSED");
  return <div className="stack"><div><div className="row between"><h1>{flatLabel(p)}</h1><StatusBadge p={p} /></div><p className="muted">{p.areaName} › {p.subAreaName} · {p.code}</p><div className="row"><a className="btn sm wa" href="#share">Share on WhatsApp</a>{edit && <><Link className="btn sm" href={`/flats/${id}/edit`}>Edit flat</Link><form action={verifyFlatAction}><input type="hidden" name="id" value={id} /><button className="btn sm" type="submit">Mark verified today</button></form></>}</div></div><Notice error={error} ok={ok} />
    <div className="card stack"><h2>Photos &amp; videos</h2><MediaGallery propertyId={id} items={media} canEdit={edit} />
      {!media.length && <p className="muted">No photos or videos yet.</p>}{edit && (storage ? <MediaUploader propertyId={id} /> : <p className="muted">File storage isn’t set up on this server yet, so photos can’t be added. See DEPLOY.md.</p>)}</div>
    <div className="grid2"><div className="card"><h2>Details</h2><dl><dt>Type</dt><dd>{p.bhk}</dd><dt>Floor</dt><dd>{p.floor}</dd>{x.property.carpet_sqft && <><dt>Carpet</dt><dd className="num">{x.property.carpet_sqft} sq ft</dd></>}{x.property.built_up_sqft && <><dt>Built-up</dt><dd className="num">{x.property.built_up_sqft} sq ft</dd></>}{p.furnishing && <><dt>Furnishing</dt><dd>{FURN[p.furnishing]}</dd></>}{x.property.parking && <><dt>Parking</dt><dd>{x.property.parking}</dd></>}{x.property.amenities?.length > 0 && <><dt>Amenities</dt><dd>{x.property.amenities.join(", ")}</dd></>}{x.property.last_verified_at && <><dt>Last verified</dt><dd>{fmtDate(istToday(x.property.last_verified_at))}</dd></>}{x.property.broker_notes && <><dt>Notes</dt><dd>{x.property.broker_notes}</dd></>}</dl></div>
      <div className="card stack"><h2>Availability</h2><Prices p={p} />{!p.listings.length && <p className="muted">Not listed for rent or sale.</p>}
        {openListings.map((l, i) => <dl key={i} className="num">
          <dt>{l.type === "RENT" ? "Rent terms" : "Sale terms"}</dt><dd>{l.is_negotiable ? "Negotiable" : "Fixed price"}{l.status === "UNDER_NEGOTIATION" ? " · Under negotiation" : l.status === "TEMPORARILY_UNAVAILABLE" ? " · Temporarily unavailable" : ""}</dd>
          {l.deposit !== null && <><dt>Deposit</dt><dd>{formatINR(l.deposit)}</dd></>}
          {l.maintenance !== null && <><dt>Maintenance</dt><dd>{formatINR(l.maintenance)} /month</dd></>}
          {l.tenant_preference && <><dt>Preferred tenant</dt><dd>{l.tenant_preference}</dd></>}
          {l.terms && <><dt>Terms</dt><dd>{l.terms}</dd></>}
        </dl>)}</div></div>
    <section id="share" className="card stack"><div><h2 style={{ marginBottom: ".2rem" }}>Share with customer on WhatsApp</h2><small className="muted">Paste the customer’s mobile number, choose English, Hindi, or Marathi, and send full property details directly on WhatsApp.</small></div><SharePropertyWhatsApp property={p} brokerName={me} /></section>
    <div className="grid2"><div className="card"><h2>Owner</h2>{p.owners.map(o => contacts ? <div key={o.mobile}><Contact name={o.name} mobile={o.mobile} role="Owner" />{o.id && <small><Link href={`/owners/${o.id}`}>Owner profile</Link></small>}</div> : <p key={o.mobile}>{o.name}</p>)}</div>
      <div className="card"><h2>Tenant</h2>{p.tenancy && x.tenancy ? <>{contacts && <Contact name={p.tenancy.tenantName} mobile={p.tenancy.tenantMobile} role="Tenant" />}<dl className="num"><dt>Rent</dt><dd>{formatINR(x.tenancy.rent)} /month</dd>{x.tenancy.move_in && <><dt>Moved in</dt><dd>{fmtDate(x.tenancy.move_in)}</dd></>}<dt>Leaving</dt><dd>{x.tenancy.move_out ? fmtDate(x.tenancy.move_out) : "No date yet"}</dd>{x.tenancy.agreement_end && <><dt>Agreement</dt><dd>{x.tenancy.agreement_start ? fmtDate(x.tenancy.agreement_start) + " – " : "ends "}{fmtDate(x.tenancy.agreement_end)}</dd><dt>Renewal reminder</dt><dd>suggested {fmtDate(suggestRenewalDate(x.tenancy.agreement_end))}</dd></>}</dl></> : <p className="muted">No tenant at the moment.</p>}</div></div>
    {edit && pending && <div className="card stack"><h2>Update</h2>
      <form className="form" action={changeDateAction}><input type="hidden" name="propertyId" value={id} /><div><label htmlFor="nd">{p.tenancy ? "Tenant is now leaving on" : "Now vacant from"}</label><input id="nd" name="newDate" type="date" min={istToday()} required /></div><div style={{ alignSelf: "end" }}><button className="btn" type="submit">Change date</button></div></form>
      {p.tenancy && <form className="form" action={markVacatedAction}><input type="hidden" name="propertyId" value={id} /><div><label htmlFor="mo">Tenant moved out on</label><input id="mo" name="movedOut" type="date" max={istToday()} defaultValue={istToday()} required /></div>
        <div><label htmlFor="nr">List again at rent (₹/month, optional)</label><input id="nr" name="rent" type="number" min={1} inputMode="numeric" /></div><div style={{ alignSelf: "end" }}><button className="btn primary" type="submit">Confirm move-out</button></div></form>}</div>}
    {edit && p.tenancy && x.tenancy && <form className="card form" action={updateTenantAction}><h2 className="full">Tenant &amp; agreement</h2><input type="hidden" name="propertyId" value={id} />
      <div><label htmlFor="tn">Name</label><input id="tn" name="tenantName" defaultValue={x.tenancy.full_name} required /></div><div><label htmlFor="tm">Mobile</label><input id="tm" name="tenantMobile" type="tel" defaultValue={x.tenancy.mobile.replace("+91", "")} required /></div>
      <div><label htmlFor="tam">Alternate mobile</label><input id="tam" name="altMobile" type="tel" defaultValue={x.tenancy.alt_mobile?.replace("+91", "") ?? ""} /></div><div><label htmlFor="te">Email</label><input id="te" name="email" type="email" defaultValue={x.tenancy.email ?? ""} /></div>
      <div><label htmlFor="tr">Monthly rent (₹)</label><input id="tr" name="rent" type="number" min={1} defaultValue={x.tenancy.rent} required /></div><div><label htmlFor="td">Security deposit (₹)</label><input id="td" name="deposit" type="number" min={0} defaultValue={x.tenancy.deposit ?? ""} /></div>
      <div><label htmlFor="tmi">Moved in on</label><input id="tmi" name="moveIn" type="date" defaultValue={x.tenancy.move_in ?? ""} /></div><div><label htmlFor="tas">Agreement starts</label><input id="tas" name="agreementStart" type="date" defaultValue={x.tenancy.agreement_start ?? ""} /></div>
      <div><label htmlFor="tae">Agreement ends</label><input id="tae" name="agreementEnd" type="date" defaultValue={x.tenancy.agreement_end ?? ""} /></div><div><label htmlFor="tec">Emergency contact</label><input id="tec" name="emergency" defaultValue={x.tenancy.emergency_contact ?? ""} /></div>
      <div className="full"><label htmlFor="tnt">Notes</label><input id="tnt" name="notes" defaultValue={x.tenancy.tenant_notes ?? ""} /></div><div className="full"><button className="btn primary" type="submit">Save tenant details</button></div></form>}
    {edit && <FlatManage id={id} listings={listings} owners={links} hasTenant={!!p.tenancy} canDelete={can(actor, "inventory:delete")} />}
    {fus.length > 0 && <><h2>Pending follow-ups</h2><FollowUpList items={fus} returnTo={`/flats/${id}`} /></>}
    <div className="grid2"><div className="card"><FollowUpForm propertyId={id} ownerId={ownerId} returnTo={`/flats/${id}`} /></div>{contacts && <div className="card"><ContactLogForm propertyId={id} ownerId={ownerId} returnTo={`/flats/${id}`} /></div>}</div>
    {x.history.length > 0 && <div className="card"><h2>Previous tenants</h2>{x.history.map((h, i) => <p key={i} className="num">{h.name} <small>{h.move_in ? fmtDate(h.move_in) : "?"} – {fmtDate(h.move_out)}</small></p>)}</div>}</div>;
}
