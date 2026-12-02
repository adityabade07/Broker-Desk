import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
/** Applies db/migrations/*.sql in name order, each in its own transaction, once. Returns the files applied. */
export async function migrate(pool: Pool, dir = join(process.cwd(), "db/migrations")) {
  await pool.query("CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await pool.query("SELECT name FROM _migrations")).rows.map(r => r.name)), applied: string[] = [];
  for (const f of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const c = await pool.connect();
    try { await c.query("BEGIN"); await c.query(readFileSync(join(dir, f), "utf8")); await c.query("INSERT INTO _migrations (name) VALUES ($1)", [f]); await c.query("COMMIT"); applied.push(f); }
    catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
  }
  return applied;
}
