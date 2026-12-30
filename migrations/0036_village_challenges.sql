-- A single optional monthly goal. Progress is derived from public listings.
ALTER TABLE villages ADD COLUMN challenge_json TEXT CHECK (challenge_json IS NULL OR json_valid(challenge_json));
