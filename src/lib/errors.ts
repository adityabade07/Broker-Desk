import { ForbiddenError } from "./policy";
import { LifecycleError } from "./lifecycle";
import { isDuplicateFlat } from "../db/quick-add";
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Incorrect email or password.", LOCKED: "Too many attempts. Please wait 15 minutes and try again.",
  DATE_NOT_FUTURE: "The vacant-from date must be in the future. For a flat that is free today, choose “Vacant now”.", MOVE_IN_AFTER_MOVE_OUT: "The move-in date is after the move-out date.",
  MOVE_OUT_IN_FUTURE: "A move-out can only be confirmed once it has happened.", DATE_IN_PAST: "That date is in the past.", NOTHING_TO_CHANGE: "There is no vacating date to change on this flat.",
  BAD_TYPE: "That file type isn’t supported. Use JPEG, PNG or WebP photos and MP4, MOV or WebM videos.", TOO_LARGE: "That file is too large (photos up to 15 MB, videos up to 150 MB).", TOO_MANY: "This flat has reached the limit for photos or videos.", UPLOAD_MISSING: "The upload didn’t arrive. Please try again.", SIZE_MISMATCH: "The upload was incomplete. Please try again.", BAD_FILE: "That file isn’t a valid photo or video.", NOT_IMAGE: "Only photos can be the cover.", STORAGE_OFF: "File storage isn’t set up yet. See DEPLOY.md.", BAD_LINK: "This upload link is invalid or has expired.",
  OWNER_NOT_FOUND: "That owner no longer exists.", NOT_FOUND: "Record not found.", BAD_TRANSITION: "This tenancy has already ended.", FOLLOWUP_BAD_TRANSITION: "This follow-up is already completed or cancelled.", DATE_BEFORE_MOVE_IN: "That date is before the tenant’s move-in date.",
  RATE_LIMITED: "Too many failed attempts from this network. Please try again in 15 minutes.", EMAIL_TAKEN: "A user with that email already exists.", LAST_SUPER_ADMIN: "You can’t remove the last Super Admin.", WRONG_CURRENT_PASSWORD: "Your current password is incorrect.", SOLD_IN_FUTURE: "The sale date can’t be in the future.", LAST_OWNER: "A flat must keep at least one owner.", HAS_TENANT: "This flat has a tenant. Confirm the move-out first.", MOVE_IN_TOO_FAR: "That move-in date is more than a year away. Please check it.", ARCHIVED: "This flat is archived. Restore it first.", CONFIRMATION_REQUIRED: "Tick the box to confirm the move.", SAME_SUBAREA: "It is already in that sub-area.", NAME_CONFLICT: "A society with that name already exists in that sub-area.", OPEN_TENANCY_EXISTS: "This flat already has a tenant. Confirm their move-out first.", MOVE_IN_OVERLAPS_HISTORY: "The move-in date is before the previous tenant moved out.", INVALID_TOKEN: "This link is invalid or has expired. Please request a new one.", PASSWORD_MISMATCH: "The two passwords don’t match.", SELF_CHANGE: "You can’t change your own role or deactivate yourself.", BAD_DATE: "Choose a valid date and time.", BAD_CHANNEL: "Choose how you contacted them.", DUPLICATE_FOLLOWUP: "A pending follow-up with the same purpose already exists for this.", AVAILABLE_FROM_REQUIRED: "Add the date this flat becomes available.", BEFORE_MOVE_OUT: "The available-from date is before the tenant moves out.", DUPLICATE_LISTING: "This flat already has an open listing of that type.",
};
export function msg(e: any): string {
  if (e?.name === "ZodError") { const i = e.issues[0]; const f = i?.path?.slice(-1)[0]; return i ? `${f ? String(f) + ": " : ""}${i.message}` : "Please check the form."; }
  if (e instanceof ForbiddenError) return "You don’t have permission to do that.";
  if (e instanceof LifecycleError && e.details.length) return e.details[0];
  if (e?.code === "23505" && String(e.constraint ?? "").includes("mobile")) return "Another owner already uses that mobile number.";
  if (isDuplicateFlat(e)) return "That flat number already exists in this building and wing.";
  if (e?.code === "23505") return "That already exists.";
  if (e?.code === "23503" || e?.code === "23001") return "The selected record doesn’t match or no longer exists. Please re-select.";
  if (e?.code === "23514") return "Some values are out of range or inconsistent. Please check the dates and amounts.";
  if (e?.code && MESSAGES[e.code]) return MESSAGES[e.code];
  const code = e?.code ?? e?.errors?.[0]?.code;
  if (process.env.NODE_ENV !== "production" && ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "28P01", "28000", "3D000", "42P01", "57P03"].includes(code)) { console.error(e); return `Can’t use the database (${code}). Check DATABASE_URL in .env and run “npm run migrate”. Details are in the terminal.`; }
  console.error(e); return "Something went wrong. Please try again.";
}
