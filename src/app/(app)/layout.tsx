import Link from "next/link";
import { requireUser } from "@/lib/server";
import { pool } from "@/db/pool";
import { countUnread } from "@/db/queries";
import { can } from "@/lib/policy";
import { logoutAction } from "../actions";
const base = [["/", "Dashboard"], ["/flats", "Flats"], ["/vacancies", "Upcoming vacancies"], ["/followups", "Follow-ups"], ["/owners", "Owners"], ["/tenants", "Tenants"], ["/reports", "Reports"], ["/flats/new", "Add flat"], ["/setup", "Societies & setup"]] as const;
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser(), unread = await countUnread(pool, u.actor.id);
  const links: (readonly [string, string])[] = [...base.slice(0, 3), ["/notifications", unread ? `Notifications (${unread})` : "Notifications"], ...base.slice(3), ["/account", "My account"], ...(can(u.actor, "activity:read") ? [["/activity", "Activity log"] as const] : []), ...(can(u.actor, "user:manage") ? [["/users", "Users"] as const] : [])];
  const nav = links.map(([h, t]) => <Link key={h} href={h}>{t}</Link>);
  const out = <form action={logoutAction}><button className="btn sm" type="submit">Sign out</button></form>;
  return <div className="shell"><aside className="side"><div className="brand">Broker Desk</div>{nav}<div className="spacer" /><div className="who">{u.name}<br />{u.actor.role.replace("_", " ").toLowerCase()}</div>{out}</aside>
    <div><details className="mtop"><summary>☰ Broker Desk</summary><nav className="mnav">{nav}{out}</nav></details><main className="main">{children}</main></div></div>;
}
