import { appendFileSync } from "node:fs";
export interface Mail { to: string; subject: string; text: string }
/** Production: Resend (needs RESEND_API_KEY + MAIL_FROM). Dev/test: DEV_MAIL_FILE or the console. Never silently drops mail in production. */
export async function sendMail(m: Mail, env: Record<string, string | undefined> = process.env, fetchFn: typeof fetch = fetch) {
  if (env.RESEND_API_KEY) {
    if (!env.MAIL_FROM) throw new Error("MAIL_FROM is required with RESEND_API_KEY");
    const r = await fetchFn("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: env.MAIL_FROM, to: [m.to], subject: m.subject, text: m.text }) });
    if (!r.ok) throw new Error(`Email provider refused the message (${r.status})`); return;
  }
  if (env.DEV_MAIL_FILE) { appendFileSync(env.DEV_MAIL_FILE, JSON.stringify(m) + "\n"); return; }
  if (env.NODE_ENV === "production") throw new Error("Email is not configured: set RESEND_API_KEY and MAIL_FROM");
  console.log("[dev mail]", m.to, "|", m.subject, "|", m.text);
}
export const resetEmail = (name: string, link: string) => ({ subject: "Reset your Broker Desk password", text: `Hello ${name},\n\nUse this link within 60 minutes to choose a new password:\n${link}\n\nIf you didn’t ask for this, you can ignore this email.` });
