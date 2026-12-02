import { pool } from "@/db/pool";
import { loadUsers } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { createUserAction, updateUserAccessAction } from "../../actions";
import { Notice } from "@/components/ui";
const ROLES = [["SUPER_ADMIN", "Super Admin"], ["BROKER", "Broker"], ["EMPLOYEE", "Employee / Assistant"]];
export default async function Users({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { actor } = await requireUser("user:manage"), { error, ok } = await searchParams, users = await loadUsers(pool);
  return <div className="stack"><div><h1>Users</h1><p className="muted">Super Admin can add people and change what they can do. Employees can’t export or delete; only Super Admin manages users.</p></div><Notice error={error} ok={ok} />
    <form className="card form" action={createUserAction}><h2 className="full">Add user</h2><div><label htmlFor="un">Full name</label><input id="un" name="name" required /></div><div><label htmlFor="ue">Email</label><input id="ue" name="email" type="email" required /></div>
      <div><label htmlFor="up">Temporary password</label><input id="up" name="password" type="text" autoComplete="off" required minLength={10} /></div><div><label htmlFor="ur">Role</label><select id="ur" name="role" defaultValue="EMPLOYEE">{ROLES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
      <p className="full muted">Share the password privately. They can choose their own from “Forgot your password?”.</p><div className="full"><button className="btn primary" type="submit">Add user</button></div></form>
    <div className="grid2">{users.map(u => <div className="card flat" key={u.id}><div className="row between"><h3>{u.name}</h3><span className={`badge ${u.is_active ? "green" : "grey"}`}>{u.is_active ? "Active" : "Deactivated"}</span></div><small>{u.email}</small>
      <form className="row" action={updateUserAccessAction}><input type="hidden" name="userId" value={u.id} /><select name="role" defaultValue={u.role} aria-label={`Role for ${u.name}`} style={{ flex: 1 }}>{ROLES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select><button className="btn sm" type="submit">Save role</button></form>
      <form action={updateUserAccessAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="active" value={u.is_active ? "false" : "true"} /><button className="btn sm" type="submit" disabled={u.id === actor.id}>{u.is_active ? "Deactivate" : "Reactivate"}</button></form></div>)}</div></div>;
}
