ALTER TABLE listings ADD COLUMN pin_order INTEGER NOT NULL DEFAULT 0;
UPDATE listings SET pin_order = id WHERE pinned = 1;
