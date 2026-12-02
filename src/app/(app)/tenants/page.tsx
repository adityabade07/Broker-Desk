import Link from "next/link";
import { pool } from "@/db/pool";
import { loadTenants } from "@/db/queries";
import { can } from "@/lib/policy";
import { daysUntil } from "@/lib/vacancy";
import { fmtDate } from "@/lib/vacancies";
import { formatINR } from "@/lib/property";
import { requireUser } from "@/lib/server";
import { Contact } from "@/components/ui";
export default async function Tenants() {
  const { actor } = await requireUser("inventory:read"), ts = await loadTenants(pool);
  return <div className="stack"><div><h1>Tenants</h1><p className="muted num">{ts.length} current. Past tenants stay in each flat’s history.</p></div>{!ts.length && <div className="card empty">No tenants on record.</div>}
    <div className="grid2">{ts.map((t, i) => { const ag = t.agreement_end ? daysUntil(t.agreement_end) : null;
      return <div className="card flat" key={i}><div className="row between"><h3><Link href={`/flats/${t.property_id}`}>{t.label}</Link></h3>{t.status === "NOTICE_GIVEN" && <span className="badge orange">Leaving {t.move_out ? fmtDate(t.move_out) : ""}</span>}</div>
        {can(actor, "contact:read") && <Contact name={t.name} mobile={t.mobile} role="Tenant" />}
        <div className="num">{formatINR(t.rent)} /month{t.move_in && <> · since {fmtDate(t.move_in)}</>}</div>
        {ag !== null && <span className={`badge ${ag < 0 ? "red" : ag <= 45 ? "orange" : "grey"}`} style={{ width: "fit-content" }}>{ag < 0 ? "Agreement expired" : `Agreement ends ${fmtDate(t.agreement_end!)}`}</span>}</div>; })}</div></div>;
}
