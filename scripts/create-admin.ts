import "./env";
// Usage: ADMIN_NAME="Asha" ADMIN_EMAIL=asha@example.com ADMIN_PASSWORD='...' npm run create-admin
import { pool } from "../src/db/pool";
import { migrate } from "../src/db/migrate";
import { pgStore } from "../src/db/pg-store";
import { hashPassword, passwordSchema } from "../src/lib/password";
import { planSeed } from "../src/lib/geo";
async function main() {
  await migrate(pool);
  const { ADMIN_NAME: name, ADMIN_EMAIL: email, ADMIN_PASSWORD: pw } = process.env;
  if (!name || !email || !pw) throw new Error("Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD");
  const s = pgStore(pool);
  if (!(await s.userByEmail(email.toLowerCase()))) { await s.insertUser({ name, email: email.toLowerCase(), passwordHash: await hashPassword(passwordSchema.parse(pw)), role: "SUPER_ADMIN", isActive: true, failedLogins: 0, lockedUntil: null }); console.log("Super Admin created."); } else console.log("Admin already exists.");
  const existing = (await pool.query(`SELECT a.name, COALESCE(array_agg(sa.name) FILTER (WHERE sa.name IS NOT NULL), '{}') AS sub FROM areas a LEFT JOIN sub_areas sa ON sa.area_id = a.id GROUP BY a.id`)).rows.map(r => ({ name: r.name, subAreas: r.sub }));
  const plan = planSeed(existing);
  for (const a of plan.createAreas) await pool.query("INSERT INTO areas(name,location) VALUES($1,$2)", [a.name, a.location]);
  for (const sa of plan.createSubAreas) await pool.query("INSERT INTO sub_areas(area_id,name) SELECT id,$2 FROM areas WHERE lower(name)=lower($1)", [sa.area, sa.name]);
  console.log(`Areas added: ${plan.createAreas.length}, sub-areas added: ${plan.createSubAreas.length}`);
  await pool.end();
}
main().catch(e => { console.error(e?.name === "ZodError" ? "Password problem: " + e.issues.map((i: any) => i.message).join("; ") + ".\nUse at least 10 characters with an uppercase letter, a lowercase letter and a number." : e.message ?? e); process.exit(1); });
