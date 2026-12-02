import { istToday } from "@/lib/vacancy";
import { formatINR, formatINRCompact } from "@/lib/property";
import { fmtDate } from "@/lib/vacancies";
import type { loadListings, loadOwnerLinks } from "@/db/queries";
import { saveListingAction, closeListingAction, moveInAction, markSoldAction, saveOwnersAction, archiveFlatAction } from "@/app/actions";
type L = Awaited<ReturnType<typeof loadListings>>[number]; type O = Awaited<ReturnType<typeof loadOwnerLinks>>[number];
const STATUS: Record<string, string> = { AVAILABLE: "Available", UNDER_NEGOTIATION: "Under negotiation", TEMPORARILY_UNAVAILABLE: "Temporarily unavailable" };
const money = (l: L) => (l.type === "RENT" ? `${formatINR(l.price)}/month` : formatINRCompact(l.price));
function ListingForm({ id, type, l }: { id: string; type: "RENT" | "SALE"; l?: L }) {
  const rent = type === "RENT", k = `${type}${l ? "e" : "n"}`;
  return <form className="form" action={saveListingAction}><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="type" value={type} />
    <div><label htmlFor={`pr${k}`}>{rent ? "Rent (₹/month)" : "Sale price (₹)"}</label><input id={`pr${k}`} name="price" type="number" min={1} inputMode="numeric" defaultValue={l?.price} required /></div>
    {rent && <><div><label htmlFor={`dp${k}`}>Security deposit (₹)</label><input id={`dp${k}`} name="deposit" type="number" min={0} inputMode="numeric" defaultValue={l?.deposit ?? ""} /></div><div><label htmlFor={`mt${k}`}>Maintenance (₹/month)</label><input id={`mt${k}`} name="maintenance" type="number" min={0} inputMode="numeric" defaultValue={l?.maintenance ?? ""} /></div></>}
    <div><label htmlFor={`af${k}`}>Available from</label><input id={`af${k}`} name="availableFrom" type="date" defaultValue={l?.available_from ?? ""} /></div>
    <div><label htmlFor={`st${k}`}>Status</label><select id={`st${k}`} name="status" defaultValue={l?.status ?? "AVAILABLE"}>{Object.entries(STATUS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
    {rent && <div className="full"><label htmlFor={`tp${k}`}>Preferred tenant</label><input id={`tp${k}`} name="tenantPreference" defaultValue={l?.tenant_preference ?? ""} placeholder="Family, bachelors, company lease…" /></div>}
    <div className="full"><label htmlFor={`tm${k}`}>{rent ? "Rental terms" : "Ownership details"}</label><input id={`tm${k}`} name="terms" defaultValue={l?.terms ?? ""} /></div>
    <div className="full"><label><input type="checkbox" name="isNegotiable" defaultChecked={l?.is_negotiable ?? true} style={{ width: "auto", minHeight: 0 }} /> Price is negotiable</label></div>
    <div className="full"><button className="btn primary" type="submit">{l ? "Save changes" : `List for ${rent ? "rent" : "sale"}`}</button></div></form>;
}
export default function FlatManage({ id, listings, owners, hasTenant, canDelete }: { id: string; listings: L[]; owners: O[]; hasTenant: boolean; canDelete: boolean }) {
  const open = listings.filter(l => l.status !== "CLOSED"), past = listings.filter(l => l.status === "CLOSED"), cur = owners.filter(o => !o.ended_on), prev = owners.filter(o => o.ended_on), today = istToday();
  return <div className="stack">
    <h2>Manage</h2>
    {(["RENT", "SALE"] as const).map(t => { const l = open.find(x => x.type === t);
      return <details className="card" key={t}><summary><span>{l ? `${t === "RENT" ? "Rent" : "Sale"} listing · ${money(l)} · ${STATUS[l.status]}` : `List for ${t === "RENT" ? "rent" : "sale"}`}</span></summary><div className="inner stack"><ListingForm id={id} type={t} l={l} />
        {l && <form className="form" action={closeListingAction}><input type="hidden" name="propertyId" value={id} /><input type="hidden" name="type" value={t} /><div><label htmlFor={`cr${t}`}>Close this listing because</label><select id={`cr${t}`} name="reason"><option value="WITHDRAWN">Owner withdrew it</option><option value="OTHER">Other reason</option></select></div><div style={{ alignSelf: "end" }}><button className="btn" type="submit">Close listing</button></div></form>}</div></details>; })}
    {!hasTenant && <details className="card"><summary><span>A new tenant moved in</span></summary><div className="inner"><form className="form" action={moveInAction}><input type="hidden" name="propertyId" value={id} /><p className="full muted">Closes the rent listing as “rented”. The sale listing, if any, stays.</p>
      <div><label htmlFor="mn">Tenant name</label><input id="mn" name="tenantName" required /></div><div><label htmlFor="mm">Tenant mobile</label><input id="mm" name="tenantMobile" type="tel" inputMode="tel" required /></div><div><label htmlFor="ma">Alternate mobile</label><input id="ma" name="altMobile" type="tel" inputMode="tel" /></div>
      <div><label htmlFor="mr">Monthly rent (₹)</label><input id="mr" name="rent" type="number" min={1} inputMode="numeric" required /></div><div><label htmlFor="md">Security deposit (₹)</label><input id="md" name="deposit" type="number" min={0} inputMode="numeric" /></div>
      <div><label htmlFor="mi">Moved in on</label><input id="mi" name="moveIn" type="date" defaultValue={today} required /></div><div><label htmlFor="ms">Agreement starts</label><input id="ms" name="agreementStart" type="date" /></div><div><label htmlFor="me">Agreement ends</label><input id="me" name="agreementEnd" type="date" /></div>
      <div><label htmlFor="mo">Leaving on (if known)</label><input id="mo" name="expectedMoveOut" type="date" /></div><div className="full"><button className="btn primary" type="submit">Save tenant</button></div></form></div></details>}
    <details className="card"><summary><span>Flat sold</span></summary><div className="inner"><form className="form" action={markSoldAction}><input type="hidden" name="propertyId" value={id} /><p className="full muted">Closes the sale listing as “sold” and withdraws any rent listing. If you enter the buyer, they become the owner and the previous owner stays in the history. A tenant, if any, is not affected.</p>
      <div><label htmlFor="bn">Buyer’s name</label><input id="bn" name="buyerName" /></div><div><label htmlFor="bm">Buyer’s mobile</label><input id="bm" name="buyerMobile" type="tel" inputMode="tel" /></div><div><label htmlFor="so">Sold on</label><input id="so" name="soldOn" type="date" max={today} defaultValue={today} /></div>
      <div className="full"><button className="btn primary" type="submit">Mark as sold</button></div></form></div></details>
    <details className="card"><summary><span>Owners ({cur.length})</span></summary><div className="inner stack"><form className="stack" action={saveOwnersAction}><input type="hidden" name="propertyId" value={id} />
      {cur.map(o => <div className="row" key={o.id}><div style={{ flex: 1, minWidth: 150 }}><strong>{o.name}</strong><small style={{ display: "block" }}>{o.mobile}</small></div>
        <label style={{ margin: 0 }}><input type="radio" name="primary" value={o.id} defaultChecked={o.is_primary} style={{ width: "auto", minHeight: 0 }} /> Primary</label>
        <div style={{ width: 90 }}><input name={`share_${o.id}`} type="number" step="0.01" min={0} max={100} placeholder="Share %" aria-label={`Share % for ${o.name}`} defaultValue={o.share ?? ""} /></div>
        <label style={{ margin: 0 }}><input type="checkbox" name={`remove_${o.id}`} style={{ width: "auto", minHeight: 0 }} /> Remove</label></div>)}
      <div className="form"><p className="full"><strong>Add a co-owner or new owner</strong> <small>(an existing owner is matched by mobile number)</small></p><div><label htmlFor="nn">Name</label><input id="nn" name="newName" /></div><div><label htmlFor="nm">Mobile</label><input id="nm" name="newMobile" type="tel" inputMode="tel" /></div><div><label htmlFor="ns">Share %</label><input id="ns" name="newShare" type="number" step="0.01" min={0} max={100} /></div>
        <div style={{ alignSelf: "end" }}><label style={{ margin: 0 }}><input type="radio" name="primary" value="__new__" style={{ width: "auto", minHeight: 0 }} /> Make this one primary</label></div></div>
      <p className="muted">Exactly one primary owner. Shares are optional, but if you give any, give all and they must total 100%.</p><button className="btn primary" type="submit">Save owners</button></form>
      {prev.length > 0 && <div><h3 style={{ margin: ".25rem 0" }}>Previous owners</h3>{prev.map(o => <p key={o.id} className="num">{o.name} <small>until {fmtDate(o.ended_on!)}</small></p>)}</div>}</div></details>
    {past.length > 0 && <div className="card"><h2>Past listings</h2>{past.map((l, i) => <p key={i} className="num">{l.type === "RENT" ? "Rent" : "Sale"} · {money(l)} <small>· {l.closed_reason ? { RENTED: "rented", SOLD: "sold", WITHDRAWN: "withdrawn", OTHER: "closed" }[l.closed_reason] : "closed"}{l.closed_at ? ` on ${fmtDate(istToday(l.closed_at))}` : ""}</small></p>)}</div>}
    {canDelete && <details className="card"><summary><span>Archive this flat</span></summary><div className="inner"><form className="form" action={archiveFlatAction}><input type="hidden" name="propertyId" value={id} /><p className="full muted">{hasTenant ? "This flat has a tenant: confirm their move-out first." : "Hides the flat everywhere and frees its number. Nothing is deleted; you can restore it from “Archived flats”. Use this for flats added by mistake."}</p>
      <div className="full"><label htmlFor="ar">Reason (optional)</label><input id="ar" name="reason" maxLength={200} /></div><div className="full"><button className="btn" type="submit" disabled={hasTenant}>Archive flat</button></div></form></div></details>}</div>;
}
