CREATE TABLE rooms (
  code TEXT PRIMARY KEY NOT NULL,
  revision TEXT NOT NULL,
  touched INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  inbox TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX rooms_touched_idx ON rooms(touched);
