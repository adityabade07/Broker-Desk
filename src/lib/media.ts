// Shared by the browser and the server: no Node-only imports here.
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
export type MediaKind = "IMAGE" | "VIDEO";
export const LIMITS = { IMAGE: { maxBytes: 15 * 1024 * 1024, maxPerFlat: 40 }, VIDEO: { maxBytes: 150 * 1024 * 1024, maxPerFlat: 6 } } as const;
export type MCode = "BAD_TYPE" | "TOO_LARGE" | "TOO_MANY" | "NOT_FOUND" | "UPLOAD_MISSING" | "SIZE_MISMATCH" | "BAD_FILE" | "NOT_IMAGE" | "ARCHIVED" | "STORAGE_OFF" | "BAD_LINK";
export class MediaError extends Error { constructor(public code: MCode) { super(code); } }
export const kindOf = (type: string): MediaKind | null => (type in IMAGE_TYPES ? "IMAGE" : type in VIDEO_TYPES ? "VIDEO" : null);
export const extOf = (type: string) => IMAGE_TYPES[type] ?? VIDEO_TYPES[type] ?? null;
const BY_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", heic: "image/heic", heif: "image/heic" };
/** Some Android browsers report an empty type: fall back to the file extension. */
export const inferType = (name: string, type: string) => (kindOf(type) || type.startsWith("image/heic") || type.startsWith("image/heif") ? type : BY_EXT[name.toLowerCase().split(".").pop() ?? ""] ?? type);
export const isConvertibleImage = (type: string) => type.startsWith("image/"); // the phone converts any image it can decode (including iPhone HEIC) to JPEG before upload
export function validateUpload(f: { type: string; size: number }): { kind: MediaKind } {
  const kind = kindOf(f.type); if (!kind) throw new MediaError("BAD_TYPE");
  if (!Number.isFinite(f.size) || f.size <= 0 || f.size > LIMITS[kind].maxBytes) throw new MediaError("TOO_LARGE"); return { kind };
}
export const mediaKey = (propertyId: string, mediaId: string, type: string) => `flats/${propertyId}/${mediaId}.${extOf(type)}`;
export const KEY_RE = /^flats\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov|webm)$/;
/** What a file really is, from its first bytes (the name and the declared type are never trusted). */
export function sniff(b: Uint8Array): string | null {
  const s = (i: number, t: string) => t.split("").every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, "PNG") && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (s(0, "RIFF") && s(8, "WEBP")) return "image/webp";
  if (s(4, "ftyp")) return s(8, "qt  ") ? "video/quicktime" : "video/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  return null;
}
/** mp4 and mov share a container family, so either label is fine for either. */
export const matchesDeclared = (declared: string, sniffed: string | null) => !!sniffed && (declared === sniffed || (kindOf(declared) === "VIDEO" && ["video/mp4", "video/quicktime"].includes(declared) && ["video/mp4", "video/quicktime"].includes(sniffed)));
export const prettySize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
