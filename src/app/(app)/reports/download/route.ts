import { pool } from "@/db/pool";
import { loadPropertyRows } from "@/db/queries";
import { currentUser } from "@/lib/server";
import { can } from "@/lib/policy";
import { inventoryReport, inventorySummary, toCsv, toXlsx } from "@/lib/reports";
import { futureListingDate, isAvailableNow } from "@/lib/search";
import { istToday } from "@/lib/vacancy";
export async function GET(req: Request) {
  const u = await currentUser(); if (!u) return new Response("Please sign in", { status: 401 });
  if (!can(u.actor, "export:run")) return new Response("Your role cannot export reports", { status: 403 });
  const q = new URL(req.url).searchParams, type = q.get("type") ?? "inventory", format = q.get("format") === "xlsx" ? "xlsx" : "csv";
  const all = await loadPropertyRows(pool), now = new Date();
  const sums: Record<string, "societyName" | "subAreaName" | "bhk"> = { "by-society": "societyName", "by-subarea": "subAreaName", "by-type": "bhk" };
  const filters: Record<string, (p: (typeof all)[number]) => boolean> = { inventory: () => true, rent: p => isAvailableNow(p, "RENT", now), sale: p => isAvailableNow(p, "SALE", now), occupied: p => !!p.tenancy, vacating: p => !!p.tenancy?.expectedMoveOut || !!futureListingDate(p, now) };
  if (!(type in filters) && !(type in sums)) return new Response("Unknown report", { status: 400 });
  const rep = type in sums ? inventorySummary(all, sums[type]) : inventoryReport(all.filter(filters[type]), u.actor, now);
  await pool.query("INSERT INTO activity_logs(user_id,action,entity,entity_id) VALUES($1,'report.exported','Report',$2)", [u.actor.id, `${type}.${format}`]);
  const name = `broker-${type}-${istToday(now)}.${format}`, body = format === "xlsx" ? new Uint8Array(await toXlsx(rep.columns, rep.rows)) : toCsv(rep.columns, rep.rows);
  return new Response(body, { headers: { "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
