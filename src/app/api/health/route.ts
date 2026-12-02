import { pool } from "@/db/pool";
export const dynamic = "force-dynamic";
// For uptime monitors and load balancers. Production reveals only up/down; development also says what is wrong.
export async function GET() {
  const h = { "Cache-Control": "no-store" }, dev = process.env.NODE_ENV !== "production";
  try {
    await pool.query("SELECT 1");
    if (!(await pool.query("SELECT to_regclass('public.users') AS t")).rows[0].t) return Response.json({ status: "error", ...(dev && { detail: "Database is reachable but has no tables. Run: npm run migrate" }) }, { status: 503, headers: h });
    return Response.json({ status: "ok" }, { headers: h });
  } catch (e) { return Response.json({ status: "error", ...(dev && { detail: e instanceof Error ? e.message : String(e) }) }, { status: 503, headers: h }); }
}
