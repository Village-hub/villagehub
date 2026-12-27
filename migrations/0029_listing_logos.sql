-- Logo objects share the existing cover storage, quota and attempt clock.
ALTER TABLE listings ADD COLUMN logo_key TEXT;
ALTER TABLE listings ADD COLUMN logo_alt TEXT;
