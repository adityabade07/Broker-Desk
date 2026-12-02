import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { loginAction } from "../actions";
import { Notice } from "@/components/ui";
export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  if (await currentUser()) redirect("/");
  const { error, ok } = await searchParams;
  return <main className="login"><form className="card stack" action={loginAction}><div><h1>Broker Desk</h1><p className="muted">Sign in to manage your properties.</p></div>
    <Notice error={error} ok={ok} /><div><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="username" required /></div>
    <div><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
    <button className="btn primary" type="submit">Sign in</button><Link href="/forgot-password">Forgot your password?</Link></form></main>;
}
