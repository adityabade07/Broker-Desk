# Broker Desk

Property inventory and vacancy management for a real estate broker (Area → Sub-area → Society → Building → Wing → Flat).
Next.js 15 · TypeScript · PostgreSQL 16 · SQL migrations (`db/migrations`).

## Run locally
1. `cp .env.example .env` and set `DATABASE_URL` (PostgreSQL 14+ with the `pg_trgm` extension; use a Mumbai-region host for India).
2. `npm install`
3. `ADMIN_NAME="Your Name" ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-Passw0rd' npm run create-admin`
   (runs migrations, creates the first Super Admin, and creates the area Pune with sub-areas Wagholi and Bakori Road.)
4. `npm run dev` → http://localhost:3000

## If sign-in says "Something went wrong"
That message means an unexpected server error. **The real reason is printed in the terminal where `npm run dev` is running.** Common causes:
- The database has no tables yet → run `npm run migrate` (scripts read your `.env`). `http://localhost:3000/api/health` says "Database is reachable but has no tables" in development.
- `DATABASE_URL` in `.env` is wrong (host, user, password, or database name), or the database server isn't running.
- Your password contains special characters (`@ : / # ?`): URL-encode them in `DATABASE_URL`.
- You created the admin against a different database than the one in `.env`. Check with `psql "$DATABASE_URL" -c "select email, role from users"`.
In development the sign-in page now names the database problem instead of the generic message.

## Tests
- Unit and database tests: `TEST_DATABASE_URL=postgres://… npm test` (the DB tests **drop and recreate the `public` schema**: use a throwaway database).
- End-to-end smoke test: build, start (`COOKIE_SECURE=false npm start -p 3100`), then `EMAIL=… PASSWORD=… node scripts/smoke.mjs`.

## Updating to a new version
1. Unzip over your project folder (keep your `.env`; the zip never contains one).
2. `npm install`
3. `npm run migrate` (applies any new database changes; safe to run any time, and it only runs each change once).
4. Restart `npm run dev` (or redeploy). Take a backup first on a live system: `scripts/backup.sh`.

## Photos and videos
Add them in **Add flat** or on any flat's page. Locally they are stored in `./uploads` (git-ignored); for production configure S3-compatible storage or a persistent disk (see `DEPLOY.md` section 4b, which also has a phone test checklist). Works in Safari on iPhone and Chrome on Android.

## Daily reminders
Vacancy reminders (30/15/7/0 days and overdue) and rental-agreement reminders (45/30/15/7/0 days) are created once per day:
- Scheduler calls `GET /api/cron/daily` with header `Authorization: Bearer $CRON_SECRET` (e.g. Vercel Cron), or run `npm run reminders`.
- Safe to run more than once a day. Notifications appear in the app under "Notifications".

## Users and security
- Add users in the app (Super Admin → Users) or with `npm run create-user`.
- Password reset sends an email through Resend; set `RESEND_API_KEY`, `MAIL_FROM` and `APP_URL`.
- Failed logins are limited to 20 per 15 minutes per IP address and 5 per account. The IP comes from `X-Forwarded-For`, so deploy behind a host that sets it (Vercel, Railway, Render do).

## Not built yet
Document uploads (agreements, ID proofs: waiting on the personal-data review), Playwright browser tests, error monitoring (Sentry), deployment and backup guide, per-record audit-log viewer.
