-- Photos and videos of flats. Files live in private object storage; only metadata is here. Rows are soft-deleted so a failed file delete can be retried.
CREATE TABLE property_media (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('IMAGE','VIDEO')),
  storage_key text NOT NULL UNIQUE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  caption text,
  is_cover boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','READY')),
  uploaded_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  purged_at timestamptz,
  CHECK ((kind = 'IMAGE') = (content_type LIKE 'image/%')),
  CHECK (NOT is_cover OR kind = 'IMAGE')
);
CREATE UNIQUE INDEX one_cover_per_flat ON property_media (property_id) WHERE is_cover AND deleted_at IS NULL;
CREATE INDEX media_by_flat ON property_media (property_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX media_cleanup ON property_media (status, created_at) WHERE deleted_at IS NULL OR purged_at IS NULL;
