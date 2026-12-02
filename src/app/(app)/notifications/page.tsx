import { pool } from "@/db/pool";
import { loadNotifications } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { markNotificationsReadAction } from "../../actions";
import { fmtDateTime } from "@/components/ui";
export default async function Notifications() {
  const { actor } = await requireUser(), items = await loadNotifications(pool, actor.id), unread = items.filter(i => !i.read_at).length;
  return <div className="stack"><div className="row between"><div><h1>Notifications</h1><p className="muted">Vacancy and agreement reminders, created once a day.</p></div>{unread > 0 && <form action={markNotificationsReadAction}><button className="btn" name="all" value="1" type="submit">Mark all read</button></form>}</div>
    {!items.length && <div className="card empty">Nothing yet. Reminders appear 30, 15 and 7 days before a vacancy, and 45 to 0 days before an agreement ends.</div>}
    {items.map(n => <div className="card row between" key={n.id} style={n.read_at ? { opacity: .65 } : undefined}><div><span className={`badge ${n.kind === "VACANCY_OVERDUE" ? "red" : n.kind === "AGREEMENT_EXPIRING" ? "violet" : "orange"}`}>{n.kind === "AGREEMENT_EXPIRING" ? "Agreement" : "Vacancy"}</span> {n.message}</div><small>{fmtDateTime(n.created_at)}</small></div>)}</div>;
}
