-- A shared identity, with an independently reviewed profile per village.
ALTER TABLE listings ADD COLUMN organisation_key TEXT;
CREATE UNIQUE INDEX idx_listing_organisation_village
  ON listings(organisation_key, village_id) WHERE organisation_key IS NOT NULL;
CREATE TRIGGER linked_listing_primary AFTER INSERT ON listings
WHEN NEW.organisation_key IS NOT NULL AND NEW.owner_user_id IS NOT NULL
BEGIN
  INSERT INTO listing_owners(listing_id,user_id) VALUES (NEW.id,NEW.owner_user_id);
END;
