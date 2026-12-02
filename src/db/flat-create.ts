import type { Pool } from "pg";
import { applyQuickAdd } from "./quick-add";
import { planQuickAdd } from "../lib/quick-update";
const str = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined; };
const num = (fd: FormData, k: string) => { const v = str(fd, k); return v === undefined ? undefined : Number(v); };
/** Reads the Add Flat form and creates the flat, its owner, tenant and listings in one transaction. Used by the form's server action and by the JSON route that the photo uploader needs. */
export async function createFlatFromForm(db: Pool, fd: FormData, actorId: string) {
  const state = str(fd, "state"), rent = num(fd, "rent"), salePrice = num(fd, "salePrice"), deposit = num(fd, "deposit"), date = str(fd, "date");
  const hasTenant = !!(str(fd, "tenantName") || str(fd, "tenantMobile") || str(fd, "tenantRent") || str(fd, "tenantMoveIn"));
  const tenant = hasTenant ? { fullName: str(fd, "tenantName"), mobile: str(fd, "tenantMobile"), monthlyRent: num(fd, "tenantRent"), moveInDate: str(fd, "tenantMoveIn") } : undefined;
  const availability = state === "VACANT_NOW" ? { state, rent, salePrice, deposit } : state === "VACANT_FROM" ? { state, date, rent, salePrice, deposit, tenant } : { state: "OCCUPIED", tenant, vacatingOn: date };
  const plan = planQuickAdd({ property: { flatNumber: str(fd, "flatNumber"), floor: num(fd, "floor"), bhk: str(fd, "bhk"), carpetSqft: num(fd, "carpetSqft"), furnishing: str(fd, "furnishing"), brokerNotes: str(fd, "notes") },
    owner: { fullName: str(fd, "ownerName"), mobile: str(fd, "ownerMobile") }, availability });
  return applyQuickAdd(db, plan, { societyId: str(fd, "societyId") ?? "", buildingId: str(fd, "buildingId") ?? "", wingId: str(fd, "wingId") ?? null, actorId });
}
