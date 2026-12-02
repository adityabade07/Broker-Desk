import { requireUser } from "@/lib/server";
import { changePasswordAction } from "../../actions";
import { Notice } from "@/components/ui";
export default async function Account({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requireUser(), { error } = await searchParams;
  return <div className="stack"><div><h1>My account</h1><p className="muted">{u.name} · {u.email} · {u.actor.role.replace("_", " ").toLowerCase()}</p></div><Notice error={error} />
    <form className="card form" action={changePasswordAction}><h2 className="full">Change password</h2><div className="full"><label htmlFor="cp">Current password</label><input id="cp" name="current" type="password" autoComplete="current-password" required /></div>
      <div><label htmlFor="np">New password</label><input id="np" name="newPassword" type="password" autoComplete="new-password" required minLength={10} /></div><div><label htmlFor="cf">Repeat it</label><input id="cf" name="confirm" type="password" autoComplete="new-password" required /></div>
      <p className="full muted">At least 10 characters with upper and lower case letters and a number. You’ll be signed out everywhere afterwards.</p><div className="full"><button className="btn primary" type="submit">Change password</button></div></form></div>;
}
