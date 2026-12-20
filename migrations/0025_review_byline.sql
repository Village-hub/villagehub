-- Only reviews explicitly published with email consent may show the account address.
-- Keep the full address in users, outside the 40-character review name field.
ALTER TABLE listing_reviews ADD COLUMN use_email INTEGER NOT NULL DEFAULT 0 CHECK(use_email IN (0,1));

-- Choosing a name retires the fallback permanently, even if the name is later cleared.
CREATE TRIGGER replace_review_email AFTER UPDATE OF display_name ON users
WHEN NEW.display_name IS NOT NULL
BEGIN
  UPDATE listing_reviews SET display_name=NEW.display_name, use_email=0, revision=revision+1
    WHERE user_id=NEW.id AND use_email=1;
END;
