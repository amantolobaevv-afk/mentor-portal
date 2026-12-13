CREATE TABLE IF NOT EXISTS request_limits (
  owner TEXT NOT NULL,
  action TEXT NOT NULL,
  hour INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (owner, action)
);
