import { z } from "zod";
import { pool } from "@/db/pool";
import { apiUser, json, jsonError } from "@/lib/api";
import { normalizeIndianMobile } from "@/lib/phone";
import { tx, audit } from "@/db/quick-add";

const shareSchema = z.object({
  customerMobile: z.string().transform((v, ctx) => {
    const n = normalizeIndianMobile(v);
    if (!n) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
    return n ?? v;
  }),
  customerName: z.string().trim().max(100).optional(),
  lang: z.enum(["en", "hi", "mr"]),
});

const LANG_LABEL: Record<"en" | "hi" | "mr", string> = { en: "English", hi: "Hindi", mr: "Marathi" };

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await apiUser(req, "contact:read");
  if ("error" in a) return a.error;
  try {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Record not found." }, 404);
    const body = await req.json().catch(() => ({}));
    const d = shareSchema.parse(body);

    const exists = await pool.query("SELECT 1 FROM properties WHERE id = $1 AND archived_at IS NULL", [id]);
    if (!exists.rowCount) return json({ error: "Record not found." }, 404);

    const note = `Shared property details on WhatsApp (${LANG_LABEL[d.lang]}) with ${d.customerMobile}${d.customerName ? ` (${d.customerName})` : ""}`.slice(0, 500);
    await tx(pool, async c => {
      await c.query(
        "INSERT INTO contact_logs(property_id, channel, note, user_id) VALUES($1, 'WHATSAPP', $2, $3)",
        [id, note, a.user.actor.id]
      );
      await audit(c, a.user.actor.id, "property.shared", "Property", id);
    });
    return json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
