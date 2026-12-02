# Deploying Broker Desk

This guide takes you from the code to a live system a broker can use. Items marked **(verified)** were run in development; items marked **(not verified)** need you to confirm them in your own environment.

## 1. What you need
| Piece | Notes |
|---|---|
| A host for the Next.js app | Any Node 20+ host (Railway, Render, Fly.io, a VPS) or the included `Dockerfile` **(not verified)**. Must serve HTTPS. |
| PostgreSQL 14+ | Needs the `pg_trgm` extension (most managed services allow it). Pick a region in India (for example AWS RDS Mumbai, `ap-south-1`) for speed; check your provider's region list. |
| Email (Resend) | For password-reset emails. Verify your sending domain in Resend first. |
| A daily scheduler | To call the reminder endpoint (most hosts have cron). |

## 2. Environment variables
| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string. Add `?sslmode=require` for managed databases. |
| `APP_URL` | yes | Public address, e.g. `https://desk.example.com`. Used in reset links. Without it, password reset is disabled (by design). |
| `COOKIE_SECURE` | yes | Leave `true` (default in production). |
| `RESEND_API_KEY`, `MAIL_FROM` | yes | Password-reset email. |
| `CRON_SECRET` | yes | Long random string protecting `/api/cron/daily`. |

Never commit these. Set them in your host's secrets screen.

## 3. First deployment
1. Create the database and a database user that owns it.
2. Build: `npm ci && npm run build` **(verified)**. The output in `.next/standalone` is self-contained; copy `.next/static` and `public` beside it, then run `node server.js` with `PORT` and `HOSTNAME=0.0.0.0` **(verified)**.
3. Create the tables and the first account (one time): `ADMIN_NAME=... ADMIN_EMAIL=... ADMIN_PASSWORD='...' npm run create-admin` **(verified)**. This also creates the area Pune with Wagholi and Bakori Road.
4. Open the site, sign in, and add the other users under **Users**.
5. Schedule the reminder job once a day (morning is sensible): `GET https://your-domain/api/cron/daily` with header `Authorization: Bearer <CRON_SECRET>` **(verified locally)**.
6. Point an uptime monitor (UptimeRobot, Better Stack, etc.) at `GET /api/health`. It returns `{"status":"ok"}` or HTTP 503 **(verified)**.

## 4. Every later release
1. **Take a backup first** (section 5).
2. Deploy the new build.
3. Run `npm run migrate` before the new version starts taking traffic. Migrations are forward-only and only run once **(verified)**.
4. Check `/api/health` and sign in.

Rollback: redeploy the previous build. If a release added a migration, restore the pre-release backup instead (migrations are not reversed automatically).

## 4b. Photos and videos (file storage)
Files are never stored in the database or made public. They go to private storage and are shown through links that expire (photos and videos: 1 hour; uploads: 15 minutes). Choose **one**:

**Option A, recommended: S3-compatible cloud storage** (Amazon S3 in Mumbai `ap-south-1`, Cloudflare R2, Backblaze B2, ...)
1. Create a **private** bucket (block all public access).
2. Create an access key that can read, write and delete **only that bucket**.
3. Set these environment variables: `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION` (use `auto` for R2), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and for R2/B2/MinIO also `S3_ENDPOINT` (and `S3_FORCE_PATH_STYLE=true` if the provider needs it).
4. Add a **CORS rule** on the bucket, otherwise phones cannot upload (the upload goes straight from the phone to the bucket):
```json
[{ "AllowedOrigins": ["https://YOUR-DOMAIN"], "AllowedMethods": ["PUT", "GET", "HEAD"], "AllowedHeaders": ["Content-Type"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
```
5. Your database backups do **not** contain the files. Turn on the bucket's versioning or replication, or copy the bucket regularly.

**Option B: the server's own disk** (only if the server has a **persistent** disk): `STORAGE_DRIVER=local`, `UPLOAD_DIR=/path/on/the/persistent/disk`, `MEDIA_SECRET` (a long random string). On hosts where the disk is wiped at every deploy (most platform-as-a-service hosts), every photo would be lost: use Option A there. Include `UPLOAD_DIR` in your backups.

If neither is set in production, the app switches photo uploads off and says why; nothing breaks.

**Limits:** photos are shrunk on the phone to about 1600 pixels (roughly 200 to 400 KB) and the GPS location phones embed in photos is removed. Each flat holds up to 40 photos and 6 videos; videos up to 150 MB (MP4, MOV or WebM). The server checks every file is really what it claims to be, whatever its name. The daily job removes abandoned uploads.

**Verified in development:** the whole flow on both options (the S3 option against a fake S3 server), including a 40 MB video, partial downloads for video playback, rejection of fake and oversized files, and deletion from storage. **Not verified, please check once yourself:** a real S3 or R2 bucket (especially the CORS rule), the phone camera and photo-library behaviour, and video playback on your own phones. Use the checklist below.

### Phone test checklist (10 minutes, on a real iPhone and a real Android phone)
- [ ] Sign in; the Add flat form is easy to use and the keyboard doesn't zoom the page.
- [ ] Add flat → **Choose photos or videos** → pick 2 photos from the library and 1 short video → **Save flat**. Progress bars show, then you land on the flat with all three.
- [ ] On the flat: **Take a photo** opens the camera; the new photo appears.
- [ ] Tap a photo (opens full size); play the video inline; seek forward in it.
- [ ] iPhone: a photo that was taken as HEIC uploads and displays (Settings › Camera › Formats can be left on High Efficiency).
- [ ] Switch airplane mode on during a larger upload, then off: it retries or offers **Try again**.
- [ ] **Make cover** and **Delete** work, and the cover appears on the Flats list.
- [ ] Share the link to a second phone and sign in as an Employee: they can add photos.
- [ ] Browser menu › **Add to Home Screen**: the Broker Desk icon appears and opens full screen.

**Known limits:** iPhone videos recorded in "High Efficiency" (HEVC) play on iPhones, Macs and most recent Android phones, but not in some Windows browsers; Settings › Camera › Formats › **Most Compatible** avoids that. Videos are uploaded as they are (not compressed), so a long 4K clip may exceed 150 MB: record at 1080p or trim it. There are no separate thumbnails, so a flat with many photos loads them lazily.

## 5. Backups
Use **two layers**:
1. **The database provider's automatic backups with point-in-time recovery**, turned on and set to at least 7 days. This is your main protection.
2. **Your own offsite copy**: `DATABASE_URL=... BACKUP_DIR=/secure/path scripts/backup.sh` (daily or weekly) **(verified)**. It writes a compressed, owner-only file and checks it is readable. Copy it to a different provider or bucket. A backup on the same server is not a backup. Backups contain owners' and tenants' phone numbers: store them encrypted and restrict who can read them.

**Restore drill, every quarter:** `DATABASE_URL=... scripts/restore-check.sh /path/to/backup.dump` **(verified)**. It restores into a scratch database, checks every table and the integrity rules (duplicate-flat prevention, one open tenancy per flat, append-only audit log), then deletes the scratch database. It fails loudly on a damaged file **(verified)**. A backup you have never restored is a hope, not a backup.

## 6. Monitoring
- **Up/down:** the health check above.
- **Errors:** the app writes one JSON line per server error to its logs (`"level":"error"`) **(verified in code, not triggered in tests)**. Turn on your host's log retention and set an alert on that text. For richer alerts add Sentry later **(not done)**.
- **Who did what:** the **Activity log** screen shows sign-ins, exports and changes, and cannot be edited.

## 7. Security checklist before go-live
- [ ] HTTPS only; `APP_URL` starts with `https://`.
- [ ] Database not reachable from the public internet except from the app host (firewall or private network).
- [ ] Strong unique password for the first Super Admin; every person has their own account.
- [ ] Employees given the **Employee** role (cannot export, delete or manage users).
- [ ] Host passes the real visitor address in `X-Forwarded-For` (needed for the login limit; Railway, Render, Fly and Vercel do).
- [ ] Provider backups with point-in-time recovery turned on, and one restore drill done.
- [ ] Deploy logs checked once for stray secrets.

## 8. Personal data
The app stores owners' and tenants' names and phone numbers. In India this falls under the Digital Personal Data Protection Act, 2023. Practical points: collect only what you need, tell people why, let only staff who need contact details see them (done: roles), keep exports restricted (done: export permission and logging), and decide how long to keep former tenants' records. Please have a lawyer review your notice and retention choices. Do not upload ID proofs or agreements until that is settled.

## 9. Known limits
- Photos and videos are supported; documents (agreements, ID proofs) are deliberately not, until the personal-data review in section 8 is done.
- Search loads the broker's whole inventory and filters in the app. This is comfortable for a few thousand flats; beyond roughly 10,000, move the filters into SQL.
- No browser-level automated tests yet; test on a real phone before go-live.
