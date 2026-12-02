import { istToday } from "./vacancy";
import { isAvailableNow, futureListingDate, type PropertyRow } from "./search";
const countBy = (rows: PropertyRow[], key: (p: PropertyRow) => string, pred: (p: PropertyRow) => boolean = () => true) => {
  const out: Record<string, number> = {}; for (const p of rows) if (pred(p)) out[key(p)] = (out[key(p)] ?? 0) + 1; return out;
};
/** Every number is derived from the property rows; nothing is stored or hardcoded. */
export function computeDashboard(rows: PropertyRow[], counts: { areas: number; subAreas: number; societies: number; buildings: number }, now = new Date()) {
  const today = istToday(now), recentCutoff = now.getTime() - 30 * 86_400_000;
  const upDate = (p: PropertyRow) => (p.tenancy ? p.tenancy.expectedMoveOut : futureListingDate(p, now)); // a flat becoming free: tenant moving out, or owner-reported date with no tenant record
  const upcoming = (p: PropertyRow) => { const d = upDate(p); return !!d && d >= today; };
  const rent = (p: PropertyRow) => isAvailableNow(p, "RENT", now), sale = (p: PropertyRow) => isAvailableNow(p, "SALE", now);
  const vacant = (p: PropertyRow) => !p.tenancy && !p.isNotAvailable;
  return {
    stats: { ...counts, totalFlats: rows.length, availableForRent: rows.filter(rent).length, availableForSale: rows.filter(sale).length, occupied: rows.filter(p => !!p.tenancy).length,
      upcomingVacancies: rows.filter(upcoming).length, overdueVacancies: rows.filter(p => !!p.tenancy?.expectedMoveOut && p.tenancy.expectedMoveOut < today).length, vacant: rows.filter(vacant).length,
      underNegotiation: rows.filter(p => p.listings.some(l => l.status === "UNDER_NEGOTIATION")).length, recentlyAdded: rows.filter(p => p.createdAt.getTime() >= recentCutoff).length },
    charts: { rentAvailableByArea: countBy(rows, p => p.areaName, rent), rentAvailableBySubArea: countBy(rows, p => p.subAreaName, rent),
      saleAvailableByArea: countBy(rows, p => p.areaName, sale), saleAvailableBySubArea: countBy(rows, p => p.subAreaName, sale),
      occupiedVsVacant: { occupied: rows.filter(p => !!p.tenancy).length, vacant: rows.filter(vacant).length, unavailable: rows.filter(p => p.isNotAvailable && !p.tenancy).length },
      vacanciesByMonth: Object.fromEntries(Object.entries(countBy(rows, p => upDate(p)!.slice(0, 7), upcoming)).sort()),
      inventoryByBhk: countBy(rows, p => p.bhk), inventoryBySociety: countBy(rows, p => p.societyName) },
  };
}
