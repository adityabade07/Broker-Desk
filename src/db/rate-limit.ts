import type { Pool } from "pg";
export type Kind = "LOGIN_FAIL" | "RESET_REQUEST";
export async function tooMany(db: Pool, ip: string, kind: Kind, max: number, windowMinutes: number) {
  const r = await db.query("SELECT count(*)::int AS n FROM login_attempts WHERE ip = $1 AND kind = $2 AND created_at > now() - make_interval(mins => $3)", [ip, kind, windowMinutes]);
  return r.rows[0].n >= max;
}
export async function record(db: Pool, ip: string, kind: Kind) {
  await db.query("INSERT INTO login_attempts(ip, kind) VALUES ($1, $2)", [ip, kind]);
  await db.query("DELETE FROM login_attempts WHERE created_at < now() - interval '1 day'"); // keeps the table small
}
