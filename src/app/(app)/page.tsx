import Link from "next/link";
import { pool } from "@/db/pool";
import { loadPropertyRows, loadCounts, loadFollowUps } from "@/db/queries";
import { classifyFollowUps } from "@/lib/followups";
import { FollowUpList } from "@/components/forms";
import { computeDashboard } from "@/lib/dashboard";
import { requireUser } from "@/lib/server";
import { Bars, Notice } from "@/components/ui";
export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { actor } = await requireUser("inventory:read"); const { error } = await searchParams;
  const [rows, counts, fu] = await Promise.all([loadPropertyRows(pool), loadCounts(pool), loadFollowUps(pool, { assigneeId: actor.id })]), tasks = classifyFollowUps(fu), { stats: s, charts: c } = computeDashboard(rows, counts);
  const tiles: [string, number][] = [["Areas", s.areas], ["Sub-areas", s.subAreas], ["Societies", s.societies], ["Buildings", s.buildings], ["Registered flats", s.totalFlats], ["Available for rent", s.availableForRent], ["Available for sale", s.availableForSale],
    ["Occupied", s.occupied], ["Upcoming vacancies", s.upcomingVacancies], ["Move-out date passed", s.overdueVacancies], ["Vacant flats", s.vacant], ["Under negotiation", s.underNegotiation], ["Added in 30 days", s.recentlyAdded]];
  return <div className="stack"><div><h1>Dashboard</h1><p className="muted">Live figures from your property records.</p></div><Notice error={error} />
    <div className="row"><Link className="btn primary" href="/flats/new">Add flat</Link><Link className="btn" href="/setup">Add society</Link><Link className="btn" href="/flats?mode=AVAILABLE">View available flats</Link><Link className="btn" href="/vacancies">View upcoming vacancies</Link></div>
    <div className="grid">{tiles.map(([k, v]) => <div className="card stat" key={k}><b className="num">{v}</b><span>{k}</span></div>)}</div>
    {(tasks.overdue.length > 0 || tasks.today.length > 0) && <div className="stack"><h2>Your tasks</h2>{tasks.overdue.length > 0 && <><h3 style={{ margin: 0, color: "var(--red)" }}>Overdue follow-ups ({tasks.overdue.length})</h3><FollowUpList items={tasks.overdue.slice(0, 5)} returnTo="/" tone="red" /></>}{tasks.today.length > 0 && <><h3 style={{ margin: 0 }}>Today ({tasks.today.length})</h3><FollowUpList items={tasks.today.slice(0, 5)} returnTo="/" /></>}</div>}
    {s.totalFlats === 0 && <div className="card empty">No flats yet. Add a society, then add your first flat.</div>}
    <div className="grid2"><div className="card"><h2>Rent available by sub-area</h2><Bars data={c.rentAvailableBySubArea} /></div><div className="card"><h2>Sale available by sub-area</h2><Bars data={c.saleAvailableBySubArea} /></div>
      <div className="card"><h2>Occupied and vacant</h2><Bars data={c.occupiedVsVacant} /></div><div className="card"><h2>Upcoming vacancies by month</h2><Bars data={c.vacanciesByMonth} /></div>
      <div className="card"><h2>Inventory by type</h2><Bars data={c.inventoryByBhk} /></div><div className="card"><h2>Inventory by society</h2><Bars data={c.inventoryBySociety} /></div></div></div>;
}
