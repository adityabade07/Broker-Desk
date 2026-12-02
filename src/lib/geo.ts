import { z } from "zod";
const phoneLoose = z.string().trim().transform(v => v.replace(/[\s\-().]/g, "")).refine(v => /^\+?\d{8,13}$/.test(v), "Enter a valid phone number"); // society offices may use landlines
export const pincodeSchema = z.string().trim().regex(/^[1-9]\d{5}$/, "Pincode must be 6 digits");
export const isPunePincode = (p: string) => /^41[12]\d{3}$/.test(p); // Pune pincodes start 411/412: a soft warning, not an error
const mapsUrl = z.string().url().refine(u => { try { const x = new URL(u); return x.protocol === "https:" && (/(^|\.)google\.[a-z.]+$/.test(x.hostname) && x.pathname.startsWith("/maps") || ["maps.app.goo.gl", "goo.gl"].includes(x.hostname)); } catch { return false; } }, "Use a Google Maps link");
export const areaSchema = z.object({ name: z.string().trim().min(2).max(80), description: z.string().max(1000).optional(), location: z.string().max(200).optional(), assigneeId: z.string().optional() });
export const subAreaSchema = z.object({ areaId: z.string().min(1), name: z.string().trim().min(2).max(80), description: z.string().max(1000).optional(), notes: z.string().max(2000).optional() });
export const societySchema = z.object({ subAreaId: z.string().min(1), name: z.string().trim().min(2).max(120), address: z.string().trim().min(5).max(300), pincode: pincodeSchema,
  mapsUrl: mapsUrl.optional(), contactNumber: phoneLoose.optional(), managerName: z.string().max(100).optional(), managerContact: phoneLoose.optional(), notes: z.string().max(2000).optional() });
export const INITIAL_AREAS = [{ name: "Pune", location: "Pune, Maharashtra", subAreas: ["Wagholi", "Bakori Road"] }];
/** Idempotent first-run setup (real structure, not demo data): creates only what is missing, matching names case-insensitively. */
export function planSeed(existing: { name: string; subAreas: string[] }[], wanted = INITIAL_AREAS) {
  const lc = (s: string) => s.trim().toLowerCase(), have = new Map(existing.map(a => [lc(a.name), new Set(a.subAreas.map(lc))]));
  const createAreas = wanted.filter(a => !have.has(lc(a.name))).map(a => ({ name: a.name, location: a.location }));
  const createSubAreas = wanted.flatMap(a => a.subAreas.filter(s => !have.get(lc(a.name))?.has(lc(s))).map(s => ({ area: a.name, name: s })));
  return { createAreas, createSubAreas };
}
