import { z } from "zod";
/** Normalise an Indian mobile to E.164 (+91XXXXXXXXXX); returns null if invalid. */
export function normalizeIndianMobile(input: string): string | null {
  const t = input.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim();
  const plus = t.startsWith("+"), d = t.replace(/\D/g, "");
  // Only strip a country code or trunk 0 when the length proves it is one: a 10-digit number may itself start with 91.
  const national = plus
    ? (d.length === 12 && d.startsWith("91") ? d.slice(2) : "")
    : d.length === 10 ? d
    : d.length === 11 && d.startsWith("0") ? d.slice(1)
    : d.length === 12 && d.startsWith("91") ? d.slice(2)
    : d.length === 14 && d.startsWith("0091") ? d.slice(4)
    : "";
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null;
}
export const mobileSchema = z.string().transform((v, ctx) => {
  const n = normalizeIndianMobile(v);
  if (!n) ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
  return n ?? v;
});
export const whatsappLink = (e164: string, text?: string) =>
  `https://wa.me/${e164.replace("+", "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
