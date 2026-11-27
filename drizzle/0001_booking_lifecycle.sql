ALTER TABLE profiles ADD COLUMN published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1));
--> statement-breakpoint
CREATE TABLE cancelled_bookings (
  id TEXT PRIMARY KEY,
  mentor TEXT NOT NULL REFERENCES profiles(id),
  visitor TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  slot TEXT NOT NULL,
  cancelled_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX bookings_visitor_slot ON bookings(visitor, slot);
--> statement-breakpoint
CREATE INDEX cancelled_bookings_visitor ON cancelled_bookings(visitor);
--> statement-breakpoint
CREATE INDEX cancelled_bookings_mentor ON cancelled_bookings(mentor);
