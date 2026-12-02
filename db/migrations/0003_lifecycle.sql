-- Why a listing closed, ownership history, and archiving that frees the flat number.
ALTER TABLE property_listings ADD COLUMN closed_reason text CHECK (closed_reason IN ('RENTED','SOLD','WITHDRAWN','OTHER'));
ALTER TABLE property_listings ADD CONSTRAINT closed_reason_needs_closed CHECK (closed_reason IS NULL OR status = 'CLOSED');
ALTER TABLE property_owners ADD COLUMN ended_on date;
ALTER TABLE property_owners ADD CONSTRAINT ended_owner_not_primary CHECK (ended_on IS NULL OR NOT is_primary);
DROP INDEX one_primary_owner;
CREATE UNIQUE INDEX one_primary_owner ON property_owners (property_id) WHERE is_primary AND ended_on IS NULL;
ALTER TABLE properties ADD COLUMN archived_reason text;
DROP INDEX property_unique_flat;
CREATE UNIQUE INDEX property_unique_flat ON properties (building_id, coalesce(wing_id, ''), lower(flat_number)) WHERE archived_at IS NULL;
