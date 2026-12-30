-- Keep one private baseline per save, including saves made before this release.
ALTER TABLE saved_events ADD COLUMN seen_plan TEXT;
UPDATE saved_events SET seen_plan = (
  SELECT json_array(starts_at, ends_at, location, cancelled, calendar_sequence)
  FROM events WHERE id = saved_events.event_id
);
