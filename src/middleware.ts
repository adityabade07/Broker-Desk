import { NextResponse, type NextRequest } from "next/server";
// First gate only (cookie present). Every page and action re-validates the session against the database.
export function middleware(req: NextRequest) {
  if (!req.cookies.get("broker_session") && !["/login", "/forgot-password", "/reset-password", "/api/cron", "/api/health", "/manifest.webmanifest", "/icons/", "/robots.txt"].some(x => req.nextUrl.pathname.startsWith(x))) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next|favicon.ico|api/media/local).*)"] };
