-- One current request per group. The reference changes when an expired request is replaced.
CREATE TABLE volunteer_requests (
  listing_id INTEGER PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE,
  task TEXT NOT NULL CHECK(length(task) BETWEEN 1 AND 300),
  commitment TEXT NOT NULL CHECK(length(commitment) BETWEEN 1 AND 100),
  help_date TEXT NOT NULL,
  contact_url TEXT NOT NULL CHECK(length(contact_url) BETWEEN 1 AND 500)
);
