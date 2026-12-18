-- A village's choice stays local even when organisations share a profile.
ALTER TABLE listings ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));
