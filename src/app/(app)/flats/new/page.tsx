import Link from "next/link";
import { pool } from "@/db/pool";
import { loadHierarchy } from "@/db/queries";
import { requireUser } from "@/lib/server";
import { addFlatAction } from "../../../actions";
import AddFlatForm from "@/components/AddFlatForm";
import { Notice } from "@/components/ui";
export default async function NewFlat({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser("inventory:write"); const { error } = await searchParams, h = await loadHierarchy(pool);
  return <div className="stack"><div><h1>Add flat</h1><p className="muted">Record a flat that is vacant now, vacant from a future date, or occupied.</p></div><Notice error={error} />
    {h.length ? <AddFlatForm hierarchy={h} action={addFlatAction} /> : <div className="card empty">Add a society first. <Link href="/setup">Go to setup</Link></div>}</div>;
}
