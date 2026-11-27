CREATE TABLE favorites (owner TEXT NOT NULL, mentor TEXT NOT NULL, PRIMARY KEY(owner, mentor));
--> statement-breakpoint
CREATE TABLE profile_views (mentor TEXT NOT NULL REFERENCES profiles(id), visitor TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(mentor, visitor, day));
--> statement-breakpoint
CREATE TABLE booking_events (
  id INTEGER PRIMARY KEY, mentor TEXT NOT NULL REFERENCES profiles(id), visitor TEXT NOT NULL,
  kind TEXT NOT NULL, slot TEXT NOT NULL, previous_slot TEXT
);
--> statement-breakpoint
CREATE INDEX booking_events_visitor ON booking_events(visitor, id);
--> statement-breakpoint
CREATE INDEX booking_events_mentor ON booking_events(mentor, id);
--> statement-breakpoint
CREATE TRIGGER booking_created AFTER INSERT ON bookings BEGIN
  INSERT INTO booking_events (mentor, visitor, kind, slot) VALUES (NEW.mentor, NEW.visitor, 'created', NEW.slot);
END;
--> statement-breakpoint
CREATE TRIGGER booking_moved AFTER UPDATE OF slot ON bookings WHEN OLD.slot <> NEW.slot BEGIN
  INSERT INTO booking_events (mentor, visitor, kind, slot, previous_slot)
  VALUES (NEW.mentor, NEW.visitor, 'moved', NEW.slot, OLD.slot);
END;
--> statement-breakpoint
CREATE TRIGGER booking_cancelled AFTER INSERT ON cancelled_bookings BEGIN
  INSERT INTO booking_events (mentor, visitor, kind, slot) VALUES (NEW.mentor, NEW.visitor, 'cancelled', NEW.slot);
END;
