ALTER TABLE events ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1));
ALTER TABLE events ADD COLUMN calendar_sequence INTEGER NOT NULL DEFAULT 0;
UPDATE events SET cancelled=1, calendar_sequence=1, title=substr(title,12), series_id=NULL
WHERE title GLOB 'Cancelled: ?*';
