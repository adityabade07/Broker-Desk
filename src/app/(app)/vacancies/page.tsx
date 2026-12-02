import Link from "next/link";
import { pool } from "@/db/pool";
import { loadPropertyRows } from "@/db/queries";
import { vacancyList, vacancyCounts, tenancyVacancyRows, listingVacancyRows, fmtDate } from "@/lib/vacancies";
import { can } from "@/lib/policy";
import { formatINR } from "@/lib/property";
import { requireUser } from "@/lib/server";
import { Contact } from "@/components/ui";
import { templates } from "@/lib/followups";
export default async function Vacancies({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { actor, name: me } = await requireUser("inventory:read"), w = (await searchParams).w, win = w === "7" ? 7 : w === "15" ? 15 : w === "30" ? 30 : "ALL";
  const props = await loadPropertyRows(pool), byId = new Map(props.map(p => [p.id, p])), rows = [...tenancyVacancyRows(props), ...listingVacancyRows(props)];
  const { upcoming, overdue } = vacancyList(rows, win), c = vacancyCounts(rows), contacts = can(actor, "contact:read");
  const tabs: [string, string, number | string][] = [["7", "Next 7 days", c.within7], ["15", "15 days", c.within15], ["30", "30 days", c.within30], ["all", "All", upcoming.length]];
  const card = (r: (typeof upcoming)[number], late: boolean) => { const p = byId.get(r.propertyId)!, rent = p.listings.find(l => l.type === "RENT"), o = p.owners[0];
    return <div className="card flat" key={r.tenancyId}><div className="row between"><h3><Link className="t" href={`/flats/${p.id}`}>{r.label}</Link></h3>
      <span className={`badge ${late ? "red" : r.daysLeft <= 7 ? "orange" : "slate"}`}>{late ? `${-r.daysLeft} day${r.daysLeft === -1 ? "" : "s"} overdue` : r.daysLeft === 0 ? "Today" : `In ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`}</span></div>
      <div className="num">{late ? "Expected" : "Available from"} <strong>{fmtDate(r.expectedMoveOut!)}</strong>{rent && <> · expected rent <strong>{formatINR(rent.price)}</strong></>}</div>
      {late && <small>The move-out date has passed. Open the flat to confirm the move-out or change the date.</small>}
      {contacts && p.tenancy && <Contact name={p.tenancy.tenantName} mobile={p.tenancy.tenantMobile} role="Tenant" text={templates.tenantMoveOutCheck({ tenant: p.tenancy.tenantName, broker: me, flat: p.flatNumber, society: p.societyName, date: fmtDate(r.expectedMoveOut!) })} />}{contacts && o && <Contact name={o.name} mobile={o.mobile} role="Owner" text={templates.ownerVacancyCheck({ owner: o.name, broker: me, flat: p.flatNumber, society: p.societyName, date: fmtDate(r.expectedMoveOut!) })} />}
      {!p.tenancy && <small>Reported by the owner · no tenant on record</small>}</div>; };
  return <div className="stack"><div><h1>Upcoming vacancies</h1><p className="muted">Flats become available only when you confirm the move-out.</p></div>
    <nav className="tabs" aria-label="Time window">{tabs.map(([k, t, n]) => <Link key={k} href={`/vacancies?w=${k}`} aria-current={(k === "all" ? win === "ALL" : String(win) === k) ? "page" : undefined}>{t} ({n})</Link>)}</nav>
    {overdue.length > 0 && <section className="stack"><h2>Move-out date has passed ({overdue.length})</h2><div className="grid2">{overdue.map(r => card(r, true))}</div></section>}
    {!upcoming.length && !overdue.length && <div className="card empty">No upcoming vacancies. Add a vacating date on a flat to see it here.</div>}
    <div className="grid2">{upcoming.map(r => card(r, false))}</div></div>;
}
