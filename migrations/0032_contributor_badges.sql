-- One request per account. Approval and public visibility are separate decisions.
CREATE TABLE contributor_badges (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  github_username TEXT NOT NULL COLLATE NOCASE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'hidden', 'visible'))
);
CREATE UNIQUE INDEX contributor_verified_username ON contributor_badges(github_username)
  WHERE status IN ('hidden', 'visible');
