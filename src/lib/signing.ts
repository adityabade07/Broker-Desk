import { createHmac, timingSafeEqual } from "node:crypto";
type P = Record<string, string | number>;
const canon = (p: Record<string, string>) => Object.keys(p).sort().map(k => `${k}=${p[k]}`).join("\n");
const mac = (p: Record<string, string>, secret: string) => createHmac("sha256", secret).update(canon(p)).digest("base64url");
/** Query string with an `exp` (unix seconds) and a signature over every parameter. */
export function sign(p: P, secret: string): string {
  const flat = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])); return new URLSearchParams({ ...flat, sig: mac(flat, secret) }).toString();
}
/** Returns the parameters if the signature is valid and not expired; otherwise null. Any added, removed or changed parameter breaks the signature. */
export function verify(q: URLSearchParams, secret: string, nowSec = Date.now() / 1000): Record<string, string> | null {
  const sig = q.get("sig"); if (!sig) return null; const p: Record<string, string> = {}; for (const [k, v] of q) if (k !== "sig") p[k] = v;
  const exp = Number(p.exp); if (!Number.isFinite(exp) || exp <= nowSec) return null;
  const a = Buffer.from(sig), b = Buffer.from(mac(p, secret)); return a.length === b.length && timingSafeEqual(a, b) ? p : null;
}
