import Link from "next/link";
import { pool } from "@/db/pool";
import { loadArchived } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { archiveFlatAction } from "../../../actions";
import { Notice, fmtDateTime } from "@/components/ui";
export default async function Archived({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireUser("inventory:delete"); const { error, ok } = await searchParams, rows = await loadArchived(pool);
  return <div className="stack"><div><h1>Archived flats</h1><p className="muted">Hidden everywhere, nothing deleted. Restoring fails if a flat with the same number was added since.</p></div><Notice error={error} ok={ok} />
    {!rows.length && <div className="card empty">No archived flats.</div>}
    <div className="grid2">{rows.map(r => <div className="card flat" key={r.id}><h3>{r.society} · Flat {r.flat_number}</h3><small>Archived {fmtDateTime(r.archived_at)}{r.archived_reason ? ` · ${r.archived_reason}` : ""}</small>
      <form action={archiveFlatAction}><input type="hidden" name="propertyId" value={r.id} /><input type="hidden" name="archive" value="false" /><button className="btn sm" type="submit">Restore</button></form></div>)}</div><Link href="/flats">Back to flats</Link></div>;
}
