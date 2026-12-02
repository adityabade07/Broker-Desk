import Link from "next/link";
import { requestResetAction } from "../actions";
import { Notice } from "@/components/ui";
export default async function Forgot({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  return <main className="login"><form className="card stack" action={requestResetAction}><div><h1>Reset password</h1><p className="muted">Enter your email and we’ll send a link that works for 60 minutes.</p></div><Notice ok={ok} />
    <div><label htmlFor="email">Email</label><input id="email" name="email" type="email" required /></div><button className="btn primary" type="submit">Send reset link</button><Link href="/login">Back to sign in</Link></form></main>;
}
