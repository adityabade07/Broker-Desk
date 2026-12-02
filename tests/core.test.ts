import { describe, it, expect } from "vitest";
import { normalizeIndianMobile, whatsappLink } from "../src/lib/phone";
import { hashPassword, verifyPassword, passwordSchema, isLocked } from "../src/lib/password";
import { can, assertCan, maskMobile, ForbiddenError } from "../src/lib/policy";
import { vacancyBucket, daysUntil, deriveStatus } from "../src/lib/vacancy";

describe("phone", () => {
  it.each([["9876543210","+919876543210"],["+91 98765-43210","+919876543210"],["09876543210","+919876543210"]])("normalises %s", (i,o)=>expect(normalizeIndianMobile(i)).toBe(o));
  it.each([["9123456780","+919123456780"],["919123456780","+919123456780"],["+91 91234 56780","+919123456780"],["91 91234 56780","+919123456780"]])("keeps numbers that start with 91: %s", (i,o)=>expect(normalizeIndianMobile(i)).toBe(o));
  it.each(["1234567890","+9198765","+919876543210123","98765","abcdefghij",""])("rejects %s", i=>expect(normalizeIndianMobile(i)).toBeNull());
  it("builds wa.me link", ()=>expect(whatsappLink("+919876543210","Hi there")).toBe("https://wa.me/919876543210?text=Hi%20there"));
});
describe("password", () => {
  it("hashes with argon2id and verifies", async () => {
    const h = await hashPassword("Str0ngPassw0rd");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "Str0ngPassw0rd")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
  });
  it("enforces strength", () => { expect(passwordSchema.safeParse("short1A").success).toBe(false); expect(passwordSchema.safeParse("Longenough1").success).toBe(true); });
  it("locks until the lock time passes", () => { const t=new Date("2026-12-01T10:00:00Z"); expect(isLocked(new Date("2026-12-01T10:05:00Z"),t)).toBe(true); expect(isLocked(new Date("2026-12-01T09:55:00Z"),t)).toBe(false); });
});
describe("policy", () => {
  const mk = (role:any, isActive=true) => ({ id:"u", role, isActive });
  it("employee cannot delete, export or manage users", () => { for (const a of ["inventory:delete","export:run","user:manage"] as const) expect(can(mk("EMPLOYEE"),a)).toBe(false); });
  it("broker cannot manage users but can export", () => { expect(can(mk("BROKER"),"user:manage")).toBe(false); expect(can(mk("BROKER"),"export:run")).toBe(true); });
  it("super admin can do everything; inactive/anonymous nothing", () => { expect(can(mk("SUPER_ADMIN"),"user:manage")).toBe(true); expect(can(mk("SUPER_ADMIN",false),"inventory:read")).toBe(false); expect(can(null,"inventory:read")).toBe(false); });
  it("assertCan throws", () => expect(()=>assertCan(mk("EMPLOYEE"),"user:manage")).toThrow(ForbiddenError));
  it("masks mobiles without contact access", () => expect(maskMobile("+919876543210",null)).toBe("+91XXXXX10"));
});
describe("vacancy (IST)", () => {
  const now = new Date("2026-11-20T20:00:00Z"); // 21 Nov 01:30 IST
  it("uses the IST calendar date", () => expect(daysUntil("2026-11-21", now)).toBe(0));
  it.each([["2026-11-20","OVERDUE"],["2026-11-21","WITHIN_7"],["2026-11-28","WITHIN_7"],["2026-11-29","WITHIN_15"],["2026-12-06","WITHIN_15"],["2026-12-07","WITHIN_30"],["2026-12-21","WITHIN_30"],["2026-12-22","LATER"]])("%s → %s",(d,b)=>expect(vacancyBucket(d,now)).toBe(b));
  it("status: rent and sale are independent", () => {
    expect(deriveStatus({isNotAvailable:false,listings:[{type:"RENT",status:"AVAILABLE"},{type:"SALE",status:"AVAILABLE"}]})).toBe("AVAILABLE_RENT_AND_SALE");
    expect(deriveStatus({isNotAvailable:false,listings:[{type:"RENT",status:"AVAILABLE"},{type:"SALE",status:"CLOSED"}]})).toBe("AVAILABLE_RENT");
  });
  it("move-out date alone never makes a flat available", () => expect(deriveStatus({isNotAvailable:false,listings:[],tenancy:{status:"ACTIVE",expectedMoveOut:"2026-11-01"}})).toBe("VACATING_SOON"));
  it("occupied, override and negotiation", () => {
    expect(deriveStatus({isNotAvailable:false,listings:[],tenancy:{status:"ACTIVE",expectedMoveOut:null}})).toBe("OCCUPIED");
    expect(deriveStatus({isNotAvailable:true,listings:[{type:"RENT",status:"AVAILABLE"}]})).toBe("NOT_AVAILABLE");
    expect(deriveStatus({isNotAvailable:false,listings:[{type:"SALE",status:"UNDER_NEGOTIATION"}]})).toBe("UNDER_NEGOTIATION");
  });
});
