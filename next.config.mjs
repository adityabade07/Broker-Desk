import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const headers = [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Referrer-Policy", value: "same-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }];
// exceljs is deliberately NOT external: bundling it avoids the standalone file tracer missing conditional-export files of its dependencies.
export default { output: "standalone", outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)), serverExternalPackages: ["@node-rs/argon2", "pg"], poweredByHeader: false, async headers() { return [{ source: "/:path*", headers }]; } };
