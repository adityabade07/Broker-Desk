import { timingSafeEqual } from "node:crypto";
import { pool } from "@/db/pool";
import { runDailyReminders } from "@/db/reminders";
import { cleanupMedia } from "@/db/media";
import { getStorage } from "@/lib/storage";
// Call once a day, e.g. Vercel Cron or any scheduler: GET /api/cron/daily with "Authorization: Bearer $CRON_SECRET". Safe to call more often.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET; if (!secret) return new Response("CRON_SECRET is not configured", { status: 503 });
  const a = Buffer.from(req.headers.get("authorization") ?? ""), b = Buffer.from(`Bearer ${secret}`);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Unauthorized", { status: 401 });
  const reminders = await runDailyReminders(pool), st = getStorage(), media = st ? await cleanupMedia(pool, st) : null;
  return Response.json({ ...reminders, media }, { headers: { "Cache-Control": "no-store" } });
}
