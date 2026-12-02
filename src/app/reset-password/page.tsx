import Link from "next/link";
import { resetPasswordAction } from "../actions";
import { Notice } from "@/components/ui";
export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  if (!token) return <main className="login"><div className="card stack"><h1>Reset password</h1><p>This link is incomplete. <Link href="/forgot-password">Request a new one</Link>.</p></div></main>;
  return <main className="login"><form className="card stack" action={resetPasswordAction}><div><h1>Choose a new password</h1><p className="muted">At least 10 characters with upper and lower case letters and a number.</p></div><Notice error={error} /><input type="hidden" name="token" value={token} />
    <div><label htmlFor="password">New password</label><input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} /></div><div><label htmlFor="confirm">Repeat it</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" required /></div>
    <button className="btn primary" type="submit">Change password</button></form></main>;
}
