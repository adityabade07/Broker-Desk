import Link from "next/link";
import { PURPOSES } from "@/lib/followups";
import type { FollowUpRow } from "@/db/queries";
import { createFollowUpAction, logContactAction, setFollowUpStatusAction } from "@/app/actions";
import { fmtDateTime } from "./ui";
export const PURPOSE_LABEL: Record<string, string> = { OWNER_FOLLOWUP: "Follow up with owner", TENANT_FOLLOWUP: "Follow up with tenant", AVAILABILITY_VERIFICATION: "Verify availability", RENT_NEGOTIATION: "Rent negotiation", SALE_NEGOTIATION: "Sale negotiation", PROPERTY_VISIT: "Property visit", AGREEMENT_RENEWAL: "Agreement renewal" };
const PRIO: Record<string, string> = { URGENT: "red", HIGH: "orange", MEDIUM: "slate", LOW: "grey" };
export function FollowUpForm({ propertyId, ownerId, returnTo }: { propertyId?: string; ownerId?: string; returnTo: string }) {
  return <form className="form" action={createFollowUpAction}><h2 className="full">Add follow-up</h2><input type="hidden" name="returnTo" value={returnTo} />{propertyId && <input type="hidden" name="propertyId" value={propertyId} />}{ownerId && <input type="hidden" name="ownerId" value={ownerId} />}
    <div><label htmlFor="fp">Purpose</label><select id="fp" name="purpose">{PURPOSES.map(p => <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>)}</select></div><div><label htmlFor="fd">Date and time (IST)</label><input id="fd" name="dueAt" type="datetime-local" required /></div>
    <div><label htmlFor="fr">Priority</label><select id="fr" name="priority" defaultValue="MEDIUM"><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></div>
    <div className="full"><label htmlFor="fnn">Notes</label><input id="fnn" name="notes" maxLength={500} /></div><div className="full"><button className="btn" type="submit">Add follow-up</button></div></form>;
}
export function ContactLogForm({ propertyId, ownerId, returnTo }: { propertyId?: string; ownerId?: string; returnTo: string }) {
  return <form className="form" action={logContactAction}><h2 className="full">Log a contact</h2><input type="hidden" name="returnTo" value={returnTo} />{propertyId && <input type="hidden" name="propertyId" value={propertyId} />}{ownerId && <input type="hidden" name="ownerId" value={ownerId} />}
    <div><label htmlFor="cc">How</label><select id="cc" name="channel"><option value="CALL">Phone call</option><option value="WHATSAPP">WhatsApp</option><option value="SMS">SMS</option><option value="EMAIL">Email</option><option value="VISIT">Visit</option></select></div>
    <div><label htmlFor="cn">What was said</label><input id="cn" name="note" maxLength={500} /></div><div className="full"><button className="btn" type="submit">Save</button></div></form>;
}
export function FollowUpList({ items, returnTo, tone }: { items: FollowUpRow[]; returnTo: string; tone?: "red" }) {
  return <div className="stack">{items.map(f => <div className="card flat" key={f.id}><div className="row between"><h3>{PURPOSE_LABEL[f.purpose] ?? f.purpose}</h3><span className="row"><span className={`badge ${PRIO[f.priority]}`}>{f.priority.toLowerCase()}</span><span className={`badge ${tone ?? "slate"}`}>{fmtDateTime(f.dueAt)}</span></span></div>
    <div>{f.propertyId ? <Link href={`/flats/${f.propertyId}`}>{f.label}</Link> : f.ownerId ? <Link href={`/owners/${f.ownerId}`}>{f.label}</Link> : f.label}</div>{f.notes && <small>{f.notes}</small>}
    <div className="row">{(["COMPLETED", "CANCELLED"] as const).map(to => <form key={to} action={setFollowUpStatusAction}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="to" value={to} /><input type="hidden" name="returnTo" value={returnTo} /><button className="btn sm" type="submit">{to === "COMPLETED" ? "Done" : "Cancel"}</button></form>)}</div></div>)}</div>;
}
