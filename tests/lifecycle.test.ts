import { describe, it, expect } from "vitest";
import { tenantSchema, tenancySchema, planNewTenancy, giveNotice, cancelNotice, endTenancy, findOwnerMatches } from "../src/lib/tenancy";
import { vacancyList, vacancyCounts, planVacancyNotifications } from "../src/lib/vacancies";
import { followUpSchema, classifyFollowUps, transitionFollowUp, addDays, suggestRenewalDate, isDuplicatePending, templates } from "../src/lib/followups";
const code = (f: () => unknown) => { try { f(); return "ok"; } catch (e: any) { return e.code ?? e.message; } };
const t0 = { status: "ACTIVE" as const, moveInDate: "2025-06-01", expectedMoveOut: null, actualMoveOut: null };

describe("tenant and tenancy input", () => {
  it("normalises tenant mobiles", () => expect(tenantSchema.parse({ fullName: "Rahul Verma", mobile: "98765 43210" }).mobile).toBe("+919876543210"));
  it("rejects bad mobile, and bad date ordering", () => {
    expect(tenantSchema.safeParse({ fullName: "Rahul", mobile: "12345" }).success).toBe(false);
    expect(tenancySchema.safeParse({ moveInDate: "2026-01-10", expectedMoveOut: "2026-01-01", monthlyRent: 20000 }).success).toBe(false);
    expect(tenancySchema.safeParse({ moveInDate: "2026-01-01", agreementStart: "2026-01-01", agreementEnd: "2026-01-01", monthlyRent: 20000 }).success).toBe(false);
    expect(tenancySchema.safeParse({ moveInDate: "2026-01-01", agreementStart: "2026-01-01", agreementEnd: "2026-12-01", monthlyRent: 20000 }).success).toBe(true);
  });
});
describe("tenancy lifecycle", () => {
  it("blocks a second open tenancy and overlapping history", () => {
    expect(code(() => planNewTenancy("2026-01-01", [{ status: "ACTIVE", actualMoveOut: null }]))).toBe("OPEN_TENANCY_EXISTS");
    expect(code(() => planNewTenancy("2026-01-01", [{ status: "NOTICE_GIVEN", actualMoveOut: null }]))).toBe("OPEN_TENANCY_EXISTS");
    expect(code(() => planNewTenancy("2025-12-01", [{ status: "ENDED", actualMoveOut: "2025-12-31" }]))).toBe("MOVE_IN_OVERLAPS_HISTORY");
    expect(code(() => planNewTenancy("2026-01-01", [{ status: "ENDED", actualMoveOut: "2025-12-31" }]))).toBe("ok");
  });
  it("notice -> cancel -> notice -> end keeps history fields", () => {
    const n = giveNotice(t0, "2026-12-15");
    expect(n).toMatchObject({ status: "NOTICE_GIVEN", expectedMoveOut: "2026-12-15" });
    expect(cancelNotice(n)).toMatchObject({ status: "ACTIVE", expectedMoveOut: null });
    expect(endTenancy(n, "2026-12-17")).toMatchObject({ status: "ENDED", actualMoveOut: "2026-12-17", expectedMoveOut: "2026-12-15" });
  });
  it("rejects invalid transitions and dates", () => {
    const ended = endTenancy(t0, "2026-01-01");
    expect(code(() => giveNotice(ended, "2026-02-01"))).toBe("BAD_TRANSITION");
    expect(code(() => endTenancy(ended, "2026-02-01"))).toBe("BAD_TRANSITION");
    expect(code(() => cancelNotice(t0))).toBe("BAD_TRANSITION");
    expect(code(() => giveNotice(t0, "2025-01-01"))).toBe("DATE_BEFORE_MOVE_IN");
  });
});
describe("owner matching", () => {
  const owners = [{ id: "1", fullName: "Amit Sharma", mobile: "+919876501234", altMobile: "+919811111111" }, { id: "2", fullName: "Priya Nair", mobile: "+919822222222" }];
  it("exact on primary or alternate mobile", () => {
    expect(findOwnerMatches({ fullName: "Someone", mobile: "98765 01234" }, owners).exact?.id).toBe("1");
    expect(findOwnerMatches({ fullName: "Someone", mobile: "9811111111" }, owners).exact?.id).toBe("1");
  });
  it("flags similar names with a different number, ignoring order and case", () => {
    const r = findOwnerMatches({ fullName: "sharma AMIT", mobile: "9000000001" }, owners);
    expect(r.exact).toBeNull(); expect(r.possible.map(o => o.id)).toEqual(["1"]);
  });
  it("no match for unrelated people", () => expect(findOwnerMatches({ fullName: "Rohan Gupta", mobile: "9000000002" }, owners)).toEqual({ exact: null, possible: [] }));
});
const now = new Date("2026-11-20T08:30:00Z"); // 14:00 IST, 20 Nov 2026
const row = (id: string, expectedMoveOut: string | null, status: "ACTIVE" | "NOTICE_GIVEN" | "ENDED" = "NOTICE_GIVEN") => ({ tenancyId: id, propertyId: "p" + id, label: `Flat ${id}`, status, expectedMoveOut });
describe("vacancy list", () => {
  const rows = [row("a", "2026-11-25"), row("b", "2026-12-03"), row("c", "2026-12-18"), row("d", "2027-02-01"), row("e", "2026-11-10"), row("f", "2026-11-25", "ENDED"), row("g", null, "ACTIVE")];
  it("windows are cumulative and sorted", () => {
    expect(vacancyList(rows, 7, now).upcoming.map(r => r.tenancyId)).toEqual(["a"]);
    expect(vacancyList(rows, 15, now).upcoming.map(r => r.tenancyId)).toEqual(["a", "b"]);
    expect(vacancyList(rows, 30, now).upcoming.map(r => r.tenancyId)).toEqual(["a", "b", "c"]);
    expect(vacancyList(rows, "ALL", now).upcoming).toHaveLength(4);
  });
  it("keeps past-due separate; ignores ended and undated", () => {
    expect(vacancyList(rows, "ALL", now).overdue.map(r => r.tenancyId)).toEqual(["e"]);
    expect(vacancyCounts(rows, now)).toEqual({ within7: 1, within15: 2, within30: 3, overdue: 1 });
  });
  it("includes days left", () => expect(vacancyList(rows, 7, now).upcoming[0]).toMatchObject({ daysLeft: 5, bucket: "WITHIN_7" }));
});
describe("vacancy notifications", () => {
  it.each([["2027-01-30", 0], ["2026-12-18", 1], ["2026-12-04", 1], ["2026-11-26", 1], ["2026-11-20", 1], ["2026-11-10", 1]])("%s sends %i", (d, n) => expect(planVacancyNotifications([row("x", d)], ["u1"], new Set(), now)).toHaveLength(n));
  it("uses the tightest threshold when days were missed", () => expect(planVacancyNotifications([row("x", "2026-11-26")], ["u1"], new Set(), now)[0].refKey).toBe("vacancy:x:2026-11-26:7"));
  it("is idempotent per user", () => {
    const first = planVacancyNotifications([row("x", "2026-11-26")], ["u1", "u2"], new Set(), now);
    expect(first).toHaveLength(2);
    expect(planVacancyNotifications([row("x", "2026-11-26")], ["u1", "u2"], new Set(first.map(n => `${n.userId}|${n.refKey}`)), now)).toHaveLength(0);
  });
  it("re-notifies when the move-out date changes, and words the messages", () => {
    const n = planVacancyNotifications([row("x", "2026-11-27")], ["u1"], new Set(["u1|vacancy:x:2026-11-26:7"]), now);
    expect(n[0].message).toBe("Flat x: tenant moving out in 7 days (27 Nov 2026).");
    expect(planVacancyNotifications([row("y", "2026-11-10")], ["u1"], new Set(), now)[0]).toMatchObject({ kind: "VACANCY_OVERDUE" });
  });
});
describe("follow-ups", () => {
  const base = { purpose: "PROPERTY_VISIT", dueAt: "2026-11-21T10:00:00+05:30", assigneeId: "u1" };
  it("requires a link and a valid purpose", () => {
    expect(followUpSchema.safeParse(base).success).toBe(false);
    expect(followUpSchema.parse({ ...base, propertyId: "p1" }).priority).toBe("MEDIUM");
    expect(followUpSchema.safeParse({ ...base, propertyId: "p1", purpose: "GOSSIP" }).success).toBe(false);
  });
  it("splits overdue, today and upcoming in IST", () => {
    const mk = (id: string, iso: string, priority: any = "MEDIUM", status = "PENDING") => ({ id, dueAt: new Date(iso), priority, status });
    const r = classifyFollowUps([mk("late", "2026-11-20T03:30:00Z"), mk("eve", "2026-11-20T12:30:00Z", "LOW"), mk("eve2", "2026-11-20T11:30:00Z", "URGENT"),
      mk("pastMidnight", "2026-11-20T19:00:00Z"), mk("done", "2026-11-20T03:30:00Z", "LOW", "COMPLETED")], now);
    expect(r.overdue.map(x => x.id)).toEqual(["late"]);
    expect(r.today.map(x => x.id)).toEqual(["eve2", "eve"]);
    expect(r.upcoming.map(x => x.id)).toEqual(["pastMidnight"]);
  });
  it("only pending items can be completed or cancelled", () => { expect(transitionFollowUp("PENDING", "COMPLETED")).toBe("COMPLETED"); expect(code(() => transitionFollowUp("COMPLETED", "CANCELLED"))).toBe("BAD_TRANSITION"); });
  it("renewal reminder is 45 days before expiry, never in the past", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(suggestRenewalDate("2027-03-31", now)).toBe("2027-02-14");
    expect(suggestRenewalDate("2026-12-01", now)).toBe("2026-11-20");
  });
  it("detects duplicate pending follow-ups", () => {
    const ex = [{ purpose: "OWNER_FOLLOWUP", status: "PENDING", ownerId: "o1" }];
    expect(isDuplicatePending(ex, { purpose: "OWNER_FOLLOWUP", ownerId: "o1" })).toBe(true);
    expect(isDuplicatePending(ex, { purpose: "OWNER_FOLLOWUP", ownerId: "o2" })).toBe(false);
    expect(isDuplicatePending([{ ...ex[0], status: "COMPLETED" }], { purpose: "OWNER_FOLLOWUP", ownerId: "o1" })).toBe(false);
  });
  it("WhatsApp templates name the flat and society", () => {
    const m = templates.ownerVacancyCheck({ owner: "Amit", broker: "Asha", flat: "302", society: "Green Valley", date: "15 Dec 2026" });
    expect(m).toContain("302"); expect(m).toContain("Green Valley");
  });
});
