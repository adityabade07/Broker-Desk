import Link from "next/link";
import { pool } from "@/db/pool";
import { loadActivity } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { fmtDateTime } from "@/components/ui";
const LINK: Record<string, string> = { Property: "/flats/", Owner: "/owners/" };
export default async function Activity({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser("activity:read"); const q = ((await searchParams).q ?? "").trim().slice(0, 40), rows = await loadActivity(pool, q);
  return <div className="stack"><div><h1>Activity log</h1><p className="muted">Who did what, newest first (latest 200). Entries can’t be edited or deleted.</p></div>
    <nav className="tabs" aria-label="Filter">{[["", "All"], ["login", "Sign-ins"], ["report", "Exports"], ["user", "Users"], ["property", "Flats"], ["tenancy", "Tenancies"]].map(([k, t]) => <Link key={k} href={k ? `/activity?q=${k}` : "/activity"} aria-current={q === k ? "page" : undefined}>{t}</Link>)}</nav>
    {!rows.length && <div className="card empty">Nothing recorded for this filter.</div>}
    <div className="card" style={{ overflowX: "auto" }}><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th><th>From</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td className="num">{fmtDateTime(r.created_at)}</td><td>{r.who ?? "—"}</td><td><code>{r.action}</code></td>
      <td>{LINK[r.entity] && /^[0-9a-f-]{36}$/.test(r.entity_id) ? <Link href={LINK[r.entity] + r.entity_id}>{r.entity}</Link> : r.entity}</td><td className="muted">{r.ip ?? ""}</td></tr>)}</tbody></table></div></div>;
}
