import Link from "next/link";
import { pool } from "@/db/pool";
import { loadOwners } from "@/db/queries";
import { can } from "@/lib/policy";
import { requireUser } from "@/lib/server";
import { Contact } from "@/components/ui";
export default async function Owners({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { actor } = await requireUser("inventory:read"), q = (await searchParams).q ?? "", owners = await loadOwners(pool, q);
  return <div className="stack"><div><h1>Owners</h1><p className="muted num">{owners.length} shown. Owners are created when you add a flat.</p></div>
    <form className="card row" method="get"><div style={{ flex: 1, minWidth: 200 }}><label htmlFor="q">Search by name or mobile</label><input id="q" name="q" defaultValue={q} /></div><button className="btn primary" type="submit" style={{ alignSelf: "end" }}>Search</button></form>
    {!owners.length && <div className="card empty">{q ? "No owners match." : "No owners yet."}</div>}
    <div className="grid2">{owners.map(o => <div className="card flat" key={o.id}><div className="row between"><h3><Link href={`/owners/${o.id}`}>{o.name}</Link></h3><span className="badge slate num">{o.flats} flat{o.flats === 1 ? "" : "s"}</span></div>{can(actor, "contact:read") && <Contact name={o.name} mobile={o.mobile} role="Owner" />}</div>)}</div></div>;
}
