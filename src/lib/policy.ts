export type Role = "SUPER_ADMIN" | "BROKER" | "EMPLOYEE";
export type Action =
  | "user:manage" | "activity:read" | "inventory:read" | "inventory:write" | "inventory:delete"
  | "contact:read" | "export:run" | "report:read" | "followup:manage";
const grants: Record<Role, ReadonlySet<Action>> = {
  SUPER_ADMIN: new Set<Action>(["user:manage","activity:read","inventory:read","inventory:write","inventory:delete","contact:read","export:run","report:read","followup:manage"]),
  BROKER: new Set<Action>(["activity:read","inventory:read","inventory:write","inventory:delete","contact:read","export:run","report:read","followup:manage"]),
  EMPLOYEE: new Set<Action>(["inventory:read","inventory:write","contact:read","followup:manage"]),
};
export interface Actor { id: string; role: Role; isActive: boolean }
export const can = (a: Actor | null | undefined, action: Action) => !!a && a.isActive && grants[a.role].has(action);
export class ForbiddenError extends Error { constructor(action: Action) { super(`Not allowed: ${action}`); } }
export function assertCan(a: Actor | null | undefined, action: Action): asserts a is Actor {
  if (!can(a, action)) throw new ForbiddenError(action);
}
/** Hide contact data from actors who lack contact:read. */
export const maskMobile = (m: string, a: Actor | null) => (can(a, "contact:read") ? m : m.slice(0, 3) + "XXXXX" + m.slice(-2));
