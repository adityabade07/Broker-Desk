import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { pool } from "@/db/pool";
import { pgStore } from "@/db/pg-store";
import { getSession } from "@/lib/auth-service";
import { can, type Action } from "@/lib/policy";
export const COOKIE = "broker_session";
export async function currentUser() {
  const t = (await cookies()).get(COOKIE)?.value; if (!t) return null;
  const actor = await getSession(pgStore(pool), t); if (!actor) return null;
  const r = await pool.query("SELECT name, email FROM users WHERE id = $1", [actor.id]);
  return { actor, name: (r.rows[0]?.name ?? "") as string, email: (r.rows[0]?.email ?? "") as string };
}
export async function requireUser(action?: Action) {
  const u = await currentUser(); if (!u) redirect("/login");
  if (action && !can(u.actor, action)) redirect("/?error=" + encodeURIComponent("You don’t have permission to open that page"));
  return u;
}
