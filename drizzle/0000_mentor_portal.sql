CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  mentor TEXT NOT NULL REFERENCES profiles(id),
  visitor TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  slot TEXT NOT NULL,
  UNIQUE (mentor, slot)
);
--> statement-breakpoint
CREATE TABLE reviews (
  booking TEXT PRIMARY KEY REFERENCES bookings(id),
  body TEXT NOT NULL
);
