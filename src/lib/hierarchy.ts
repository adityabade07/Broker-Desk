export type HCode = "INVALID_LAYOUT" | "CONFIRMATION_REQUIRED" | "SAME_SUBAREA" | "NAME_CONFLICT";
export class HierarchyError extends Error { constructor(public code: HCode) { super(code); } }

export const flatKey = (buildingId: string, wingId: string | null, flatNumber: string) =>
  `${buildingId}|${wingId ?? ""}|${flatNumber.trim().toLowerCase()}`; // mirrors the DB unique index

export interface LayoutConfig { floors: number; flatsPerFloor: number; startFloor?: number; pattern?: "FLOOR_UNIT" | "SEQUENTIAL" }
/** FLOOR_UNIT: floor 1 -> 101..10N, floor 12 -> 1201.., floor 0 -> G01... SEQUENTIAL: 1, 2, 3... */
export function generateFlats(c: LayoutConfig): { flatNumber: string; floor: number }[] {
  const start = c.startFloor ?? 1, pattern = c.pattern ?? "FLOOR_UNIT";
  const ok = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (!ok(c.floors, 1, 100) || !ok(c.flatsPerFloor, 1, 20) || !ok(start, 0, 100)) throw new HierarchyError("INVALID_LAYOUT");
  const out: { flatNumber: string; floor: number }[] = []; let seq = 1;
  for (let i = 0; i < c.floors; i++) {
    const floor = start + i;
    for (let u = 1; u <= c.flatsPerFloor; u++) {
      const unit = String(u).padStart(2, "0");
      out.push({ floor, flatNumber: pattern === "SEQUENTIAL" ? String(seq++) : floor === 0 ? `G${unit}` : String(floor * 100 + u) });
    }
  }
  return out;
}
/** Bulk create is idempotent: flats that already exist are skipped, never duplicated or overwritten. */
export function planBulkCreate(gen: { flatNumber: string; floor: number }[], buildingId: string, wingId: string | null, existing: Set<string>) {
  const toCreate: typeof gen = [], skipped: string[] = [], seen = new Set(existing);
  for (const f of gen) { const k = flatKey(buildingId, wingId, f.flatNumber); if (seen.has(k)) skipped.push(f.flatNumber); else { seen.add(k); toCreate.push(f); } }
  return { toCreate, skipped };
}
/** Moving a society keeps its properties (they reference the society, not the sub-area). */
export function validateSocietyMove(a: { society: { name: string; subAreaId: string }; targetSubAreaId: string; targetSocietyNames: string[]; confirmed: boolean }) {
  if (a.society.subAreaId === a.targetSubAreaId) throw new HierarchyError("SAME_SUBAREA");
  if (a.targetSocietyNames.some(n => n.trim().toLowerCase() === a.society.name.trim().toLowerCase())) throw new HierarchyError("NAME_CONFLICT");
  if (!a.confirmed) throw new HierarchyError("CONFIRMATION_REQUIRED");
}
export type Kind = "area" | "subArea" | "society" | "building" | "wing";
const childName: Record<Kind, string> = { area: "sub-areas", subArea: "societies", society: "buildings", building: "wings", wing: "flats" };
/** Anything with property history must be archived, not deleted. Otherwise children must be removed or moved first. */
export function deletionCheck(kind: Kind, c: { children: number; properties: number }): { allowed: true } | { allowed: false; reason: string } {
  if (c.properties > 0) return { allowed: false, reason: `Has ${c.properties} propert${c.properties === 1 ? "y" : "ies"} on record; archive it instead of deleting` };
  if (c.children > 0) return { allowed: false, reason: `Still has ${c.children} ${childName[kind]}; remove or move them first` };
  return { allowed: true };
}
