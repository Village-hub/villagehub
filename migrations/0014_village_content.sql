ALTER TABLE villages ADD COLUMN content_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(content_json));
