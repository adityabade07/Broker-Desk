import { requireUser } from "@/lib/server";
import { can } from "@/lib/policy";
const R: [string, string, string][] = [["inventory", "Full inventory", "Every flat with status, prices, dates and contacts"], ["rent", "Available for rent", "Flats free to rent today"], ["sale", "Available for sale", "Flats free to sell today"], ["occupied", "Occupied flats", "Flats with a tenant"], ["vacating", "Vacating soon", "Tenants leaving, and owner-reported vacancies"], ["by-society", "Flats per society", "Counts only, no contact details"], ["by-subarea", "Flats per sub-area", "Counts only, no contact details"], ["by-type", "Flats per type (BHK)", "Counts only, no contact details"]];
export default async function Reports() {
  const { actor } = await requireUser("report:read"), ex = can(actor, "export:run");
  return <div className="stack"><div><h1>Reports</h1><p className="muted">Downloads open in Excel. Every export is recorded in the activity log.</p></div>{!ex && <div className="notice err">Your role can view reports but not export them.</div>}
    <div className="grid2">{R.map(([k, t, d]) => <div className="card flat" key={k}><h3>{t}</h3><small>{d}</small>{ex && <div className="row"><a className="btn sm" href={`/reports/download?type=${k}&format=csv`}>CSV</a><a className="btn sm" href={`/reports/download?type=${k}&format=xlsx`}>Excel</a></div>}</div>)}</div></div>;
}
