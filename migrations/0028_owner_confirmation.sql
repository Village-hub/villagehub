-- Confirmation attests to the published details, never to identity.
ALTER TABLE listings ADD COLUMN confirmed_at TEXT;
CREATE TRIGGER clear_confirmation AFTER UPDATE OF
  title, description, url, kind, category_id, profile_json, owner_user_id, status, archived_at
ON listings WHEN OLD.confirmed_at IS NOT NULL
BEGIN
  UPDATE listings SET confirmed_at=NULL WHERE id=NEW.id;
END;
CREATE TRIGGER clear_departed_confirmation AFTER DELETE ON listing_owners
BEGIN
  UPDATE listings SET confirmed_at=NULL WHERE id=OLD.listing_id AND confirmed_at IS NOT NULL;
END;
CREATE INDEX listings_recent_changes ON listings(village_id,updated_at DESC,id DESC)
  WHERE status='published' AND archived_at IS NULL;
