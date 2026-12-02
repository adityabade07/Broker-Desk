import "./env";
// Usage: USER_NAME="Ravi" USER_EMAIL=ravi@example.com USER_PASSWORD='...' USER_ROLE=BROKER|EMPLOYEE|SUPER_ADMIN npm run create-user
import { pool } from "../src/db/pool";
import { pgStore } from "../src/db/pg-store";
import { hashPassword, passwordSchema } from "../src/lib/password";
async function main() {
  const { USER_NAME: name, USER_EMAIL: email, USER_PASSWORD: pw, USER_ROLE: role = "EMPLOYEE" } = process.env;
  if (!name || !email || !pw) throw new Error("Set USER_NAME, USER_EMAIL and USER_PASSWORD");
  if (!["SUPER_ADMIN", "BROKER", "EMPLOYEE"].includes(role)) throw new Error("USER_ROLE must be SUPER_ADMIN, BROKER or EMPLOYEE");
  const s = pgStore(pool); if (await s.userByEmail(email.toLowerCase())) throw new Error("A user with that email already exists");
  await s.insertUser({ name, email: email.toLowerCase(), passwordHash: await hashPassword(passwordSchema.parse(pw)), role: role as any, isActive: true, failedLogins: 0, lockedUntil: null });
  console.log(`${role} created: ${email}`); await pool.end();
}
main().catch(e => { console.error(e?.name === "ZodError" ? "Password problem: " + e.issues.map((i: any) => i.message).join("; ") + ".\nUse at least 10 characters with an uppercase letter, a lowercase letter and a number." : e.message ?? e); process.exit(1); });
