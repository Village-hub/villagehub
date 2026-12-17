-- Existing posts remain village announcements. Never rebrand a deleted listing's posts.
ALTER TABLE posts ADD COLUMN listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE;
CREATE INDEX idx_posts_listing_created ON posts(listing_id, created_at);
