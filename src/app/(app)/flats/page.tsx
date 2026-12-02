import Link from "next/link";
import { pool } from "@/db/pool";
import { loadPropertyRows, loadSubAreas } from "@/db/queries";
import { filtersSchema, matches, paginate } from "@/lib/search";
import { can } from "@/lib/policy";
import { BHK } from "@/lib/property";
import { requireUser } from "@/lib/server";
import { FlatCard } from "@/components/ui";
import { loadCovers } from "@/db/media";
import { getStorage } from "@/lib/storage";
export default async function Flats({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, name: me } = await requireUser("inventory:read"), sp = await searchParams, g = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "";
  const parsed = filtersSchema.safeParse({ q: g("q"), area: g("area"), subArea: g("subArea"), society: g("society"), mode: g("mode"), bhk: g("bhk"), furnishing: g("furnishing"), minPrice: g("minPrice"), maxPrice: g("maxPrice"), dateFrom: g("dateFrom"), dateTo: g("dateTo") });
  const [rows, subs] = await Promise.all([loadPropertyRows(pool), loadSubAreas(pool)]);
  const found = parsed.success ? rows.filter(p => matches(p, parsed.data)) : [], pg = paginate(found, Number(g("page")) || 1, 20);
  const st = getStorage(), covers = st ? await loadCovers(pool, pg.items.map(p => p.id)) : new Map(), coverUrl = new Map<string, string>(await Promise.all([...covers].map(async ([id, c]) => [id as string, await st!.signedUrl(c.key, c.type)] as [string, string])));
  const qs = (n: number) => { const u = new URLSearchParams(Object.entries({ q: g("q"), area: g("area"), subArea: g("subArea"), society: g("society"), mode: g("mode"), bhk: g("bhk"), furnishing: g("furnishing"), minPrice: g("minPrice"), maxPrice: g("maxPrice"), dateFrom: g("dateFrom"), dateTo: g("dateTo"), page: String(n) }).filter(([, v]) => v)); return `/flats?${u}`; };
  return <div className="stack"><div className="row between"><div><h1>Flats</h1><p className="muted num">{parsed.success ? `${pg.total} found of ${rows.length}` : "Check the filters"}</p></div><div className="row"><Link className="btn" href="/flats/archived">Archived flats</Link><Link className="btn primary" href="/flats/new">Add flat</Link></div></div>
    <form className="card form" method="get"><div className="full"><label htmlFor="q">Search</label><input id="q" name="q" defaultValue={g("q")} placeholder="Society, flat, owner, tenant, mobile…" /></div>
      <div><label htmlFor="sa">Sub-area</label><select id="sa" name="subArea" defaultValue={g("subArea")}><option value="">All</option>{subs.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}</select></div>
      <div><label htmlFor="mode">Show</label><select id="mode" name="mode" defaultValue={g("mode")}><option value="">Everything</option><option value="AVAILABLE">Available (rent or sale)</option><option value="RENT">Available for rent</option><option value="SALE">Available for sale</option><option value="BOTH">Rent and sale</option><option value="VACATING_SOON">Vacating soon</option><option value="OCCUPIED">Occupied</option></select></div>
      <div><label htmlFor="bhk">Type</label><select id="bhk" name="bhk" defaultValue={g("bhk")}><option value="">Any</option>{BHK.map(b => <option key={b}>{b}</option>)}</select></div>
      <div><label htmlFor="fu">Furnishing</label><select id="fu" name="furnishing" defaultValue={g("furnishing")}><option value="">Any</option><option value="UNFURNISHED">Unfurnished</option><option value="SEMI_FURNISHED">Semi-furnished</option><option value="FULLY_FURNISHED">Fully furnished</option></select></div>
      <div><label htmlFor="min">Min budget (₹)</label><input id="min" name="minPrice" inputMode="numeric" defaultValue={g("minPrice")} /></div><div><label htmlFor="max">Max budget (₹)</label><input id="max" name="maxPrice" inputMode="numeric" defaultValue={g("maxPrice")} /></div>
      <div className="full row"><button className="btn primary" type="submit">Search</button><Link className="btn" href="/flats">Clear</Link><small>Budget filters need “Available for rent” or “sale” selected.</small></div></form>
    {!parsed.success && <div className="notice err">{parsed.error.issues[0].message}</div>}
    {parsed.success && !pg.items.length && <div className="card empty">{rows.length ? "No flats match these filters." : "No flats yet. Add your first flat."}</div>}
    <div className="grid2">{pg.items.map(p => <FlatCard key={p.id} p={p} contacts={can(actor, "contact:read")} cover={coverUrl.get(p.id)} brokerName={me} />)}</div>
    {pg.pages > 1 && <div className="row between"><Link className="btn" aria-disabled={pg.page <= 1} href={qs(Math.max(1, pg.page - 1))}>Previous</Link><small>Page {pg.page} of {pg.pages}</small><Link className="btn" aria-disabled={pg.page >= pg.pages} href={qs(Math.min(pg.pages, pg.page + 1))}>Next</Link></div>}</div>;
}
