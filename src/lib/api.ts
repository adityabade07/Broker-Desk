import { ForbiddenError, can, type Action } from "./policy";
import { currentUser } from "./server";
import { MediaError } from "./media";
import { msg } from "./errors";
const STATUS: Record<string, number> = { BAD_TYPE: 400, TOO_LARGE: 400, SIZE_MISMATCH: 400, BAD_FILE: 400, NOT_IMAGE: 400, UPLOAD_MISSING: 409, TOO_MANY: 409, ARCHIVED: 409, NOT_FOUND: 404, BAD_LINK: 403, STORAGE_OFF: 503 };
const PG: Record<string, number> = { "23505": 409, "23503": 400, "23001": 400, "23514": 400 }; // database "already exists" / "not found" / "invalid value"
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
/** One place that turns an error into a safe JSON answer: friendly text for expected problems, a generic message (and a log line) for anything else. */
export function jsonError(e: any) {
  const code = e?.code, known = e instanceof MediaError || e instanceof ForbiddenError || e?.name === "ZodError" || (typeof code === "string" && /^[A-Z_]+$/.test(code));
  const status = e instanceof ForbiddenError ? 403 : e?.name === "ZodError" ? 400 : STATUS[code] ?? PG[code] ?? (known ? 400 : 500);
  return json({ error: msg(e) }, status);
}
/** Signed-in user with the permission, and (for browser POSTs) a matching Origin header as a second line of defence against cross-site requests. */
export async function apiUser(req: Request, action: Action) {
  const origin = req.headers.get("origin"), host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))?.split(",")[0].trim();
  if (origin && host) {
    let originHost = "";
    try { originHost = new URL(origin).host; } catch { return { error: json({ error: "Cross-site request refused." }, 403) } as const; }
    if (originHost !== host) return { error: json({ error: "Cross-site request refused." }, 403) } as const;
  }
  const u = await currentUser(); if (!u) return { error: json({ error: "Please sign in again." }, 401) } as const;
  if (!can(u.actor, action)) return { error: json({ error: "You don’t have permission to do that." }, 403) } as const;
  return { user: u } as const;
}
