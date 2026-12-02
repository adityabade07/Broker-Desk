import { pool } from "@/db/pool";
import { loadFollowUps } from "@/db/queries";
import { classifyFollowUps } from "@/lib/followups";
import { requireUser } from "@/lib/server";
import { FollowUpList } from "@/components/forms";
import { Notice } from "@/components/ui";
export default async function FollowUps({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { actor } = await requireUser("followup:manage"), { error, ok } = await searchParams, c = classifyFollowUps(await loadFollowUps(pool, { assigneeId: actor.id }));
  return <div className="stack"><div><h1>Follow-ups</h1><p className="muted">Your pending tasks. Add new ones from a flat or an owner’s page.</p></div><Notice error={error} ok={ok} />
    {c.overdue.length > 0 && <section className="stack"><h2>Overdue ({c.overdue.length})</h2><FollowUpList items={c.overdue} returnTo="/followups" tone="red" /></section>}
    <section className="stack"><h2>Later today ({c.today.length})</h2>{c.today.length ? <FollowUpList items={c.today} returnTo="/followups" /> : <p className="muted">Nothing else due today.</p>}</section>
    <section className="stack"><h2>Upcoming ({c.upcoming.length})</h2>{c.upcoming.length ? <FollowUpList items={c.upcoming} returnTo="/followups" /> : <p className="muted">Nothing scheduled.</p>}</section></div>;
}
