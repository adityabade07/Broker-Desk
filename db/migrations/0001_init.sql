CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SEQUENCE property_seq;
CREATE TABLE users (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, name text NOT NULL, email text NOT NULL, password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'EMPLOYEE' CHECK (role IN ('SUPER_ADMIN','BROKER','EMPLOYEE')), is_active boolean NOT NULL DEFAULT true,
  failed_logins int NOT NULL DEFAULT 0, locked_until timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
CREATE TABLE sessions (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, token_hash text NOT NULL UNIQUE, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE password_resets (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE areas (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, name text NOT NULL, description text, location text, assignee_id text REFERENCES users(id) ON DELETE SET NULL, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX areas_name_key ON areas (lower(name));
CREATE TABLE sub_areas (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, area_id text NOT NULL REFERENCES areas(id) ON DELETE RESTRICT, name text NOT NULL, description text, notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX sub_areas_name_key ON sub_areas (area_id, lower(name));
CREATE TABLE societies (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, sub_area_id text NOT NULL REFERENCES sub_areas(id) ON DELETE RESTRICT, name text NOT NULL, address text NOT NULL,
  pincode text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'), maps_url text, contact_number text, manager_name text, manager_contact text, notes text, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX societies_name_key ON societies (sub_area_id, lower(name));
CREATE TABLE buildings (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, society_id text NOT NULL REFERENCES societies(id) ON DELETE RESTRICT, name text NOT NULL, floors int CHECK (floors > 0), notes text,
  UNIQUE (society_id, name), UNIQUE (id, society_id));
CREATE TABLE wings (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, building_id text NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT, name text NOT NULL, floors int CHECK (floors > 0),
  UNIQUE (building_id, name), UNIQUE (id, building_id));
CREATE TABLE properties (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, code text NOT NULL UNIQUE DEFAULT ('PR-' || lpad(nextval('property_seq')::text, 6, '0')),
  society_id text NOT NULL, building_id text NOT NULL, wing_id text, flat_number text NOT NULL CHECK (length(trim(flat_number)) > 0), floor int NOT NULL CHECK (floor BETWEEN 0 AND 150),
  bhk text NOT NULL CHECK (bhk IN ('1RK','1BHK','1.5BHK','2BHK','2.5BHK','3BHK','4BHK','5BHK','PENTHOUSE','OTHER')),
  carpet_sqft int CHECK (carpet_sqft > 0), built_up_sqft int CHECK (built_up_sqft > 0), CHECK (built_up_sqft IS NULL OR carpet_sqft IS NULL OR built_up_sqft >= carpet_sqft),
  furnishing text CHECK (furnishing IN ('UNFURNISHED','SEMI_FURNISHED','FULLY_FURNISHED')), parking text, amenities text[] NOT NULL DEFAULT '{}', broker_notes text,
  last_verified_at timestamptz, is_not_available boolean NOT NULL DEFAULT false, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (building_id, society_id) REFERENCES buildings (id, society_id), FOREIGN KEY (wing_id, building_id) REFERENCES wings (id, building_id));
CREATE UNIQUE INDEX property_unique_flat ON properties (building_id, coalesce(wing_id, ''), lower(flat_number));
CREATE INDEX properties_society_bhk ON properties (society_id, bhk);
CREATE INDEX property_flat_trgm ON properties USING gin (flat_number gin_trgm_ops);
CREATE TABLE owners (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, full_name text NOT NULL, mobile text NOT NULL UNIQUE CHECK (mobile ~ '^\+91[6-9][0-9]{9}$'),
  alt_mobile text CHECK (alt_mobile ~ '^\+91[6-9][0-9]{9}$'), whatsapp text, email text, address text, preferred_contact text, notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX owner_name_trgm ON owners USING gin (full_name gin_trgm_ops);
CREATE INDEX owner_mobile_trgm ON owners USING gin (mobile gin_trgm_ops);
CREATE TABLE property_owners (property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT, owner_id text NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  share_percent numeric(5,2) CHECK (share_percent BETWEEN 0 AND 100), is_primary boolean NOT NULL DEFAULT false, PRIMARY KEY (property_id, owner_id));
CREATE UNIQUE INDEX one_primary_owner ON property_owners (property_id) WHERE is_primary;
CREATE TABLE tenants (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, full_name text NOT NULL, mobile text NOT NULL CHECK (mobile ~ '^\+91[6-9][0-9]{9}$'),
  alt_mobile text CHECK (alt_mobile ~ '^\+91[6-9][0-9]{9}$'), email text, emergency_contact text, notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tenant_name_trgm ON tenants USING gin (full_name gin_trgm_ops);
CREATE INDEX tenant_mobile_trgm ON tenants USING gin (mobile gin_trgm_ops);
CREATE TABLE tenancies (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT, tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','NOTICE_GIVEN','ENDED')), move_in_date date, expected_move_out date, actual_move_out date, agreement_start date, agreement_end date,
  monthly_rent numeric(12,2) NOT NULL CHECK (monthly_rent > 0), deposit numeric(12,2) CHECK (deposit >= 0), notes text, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expected_move_out IS NULL OR move_in_date IS NULL OR expected_move_out >= move_in_date),
  CHECK ((status = 'ENDED') = (actual_move_out IS NOT NULL)),
  CHECK (agreement_start IS NULL OR agreement_end IS NULL OR agreement_end > agreement_start));
CREATE UNIQUE INDEX tenancy_one_open_per_property ON tenancies (property_id) WHERE status <> 'ENDED';
CREATE INDEX tenancies_status_moveout ON tenancies (status, expected_move_out);
CREATE TABLE property_listings (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('RENT','SALE')), status text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','UNDER_NEGOTIATION','TEMPORARILY_UNAVAILABLE','CLOSED')),
  available_from date, price numeric(14,2) NOT NULL CHECK (price > 0), is_negotiable boolean NOT NULL DEFAULT true, deposit numeric(12,2) CHECK (deposit >= 0), maintenance numeric(12,2) CHECK (maintenance >= 0),
  terms text, tenant_preference text, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)), CHECK (type = 'RENT' OR (deposit IS NULL AND maintenance IS NULL)));
CREATE UNIQUE INDEX listing_one_open_per_type ON property_listings (property_id, type) WHERE status <> 'CLOSED';
CREATE INDEX listings_search ON property_listings (type, status, available_from);
CREATE TABLE follow_ups (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, property_id text REFERENCES properties(id) ON DELETE RESTRICT, owner_id text REFERENCES owners(id) ON DELETE RESTRICT, tenant_id text REFERENCES tenants(id) ON DELETE RESTRICT,
  assignee_id text NOT NULL REFERENCES users(id), purpose text NOT NULL CHECK (purpose IN ('OWNER_FOLLOWUP','TENANT_FOLLOWUP','AVAILABILITY_VERIFICATION','RENT_NEGOTIATION','SALE_NEGOTIATION','PROPERTY_VISIT','AGREEMENT_RENEWAL')),
  due_at timestamptz NOT NULL, priority text NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','URGENT')), status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED','CANCELLED')),
  notes text, created_at timestamptz NOT NULL DEFAULT now(), CHECK (property_id IS NOT NULL OR owner_id IS NOT NULL OR tenant_id IS NOT NULL));
CREATE INDEX follow_ups_due ON follow_ups (assignee_id, status, due_at);
CREATE TABLE contact_logs (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, owner_id text REFERENCES owners(id), tenant_id text REFERENCES tenants(id), property_id text REFERENCES properties(id),
  channel text NOT NULL CHECK (channel IN ('CALL','WHATSAPP','SMS','EMAIL','VISIT')), note text, user_id text NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE notifications (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind text NOT NULL, ref_key text NOT NULL, message text NOT NULL,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, ref_key));
CREATE TABLE activity_logs (id text PRIMARY KEY DEFAULT gen_random_uuid()::text, user_id text REFERENCES users(id), action text NOT NULL, entity text NOT NULL, entity_id text NOT NULL, diff jsonb, ip text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX activity_entity ON activity_logs (entity, entity_id);
CREATE FUNCTION forbid_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'activity_logs is append-only' USING ERRCODE = 'integrity_constraint_violation'; END $$;
CREATE TRIGGER activity_logs_append_only BEFORE UPDATE OR DELETE ON activity_logs FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
