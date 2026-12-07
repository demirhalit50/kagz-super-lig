CREATE TABLE "daily_seals" (
	"day" text PRIMARY KEY NOT NULL,
	"prev_hash" text,
	"hash" text NOT NULL,
	"leaves" jsonb NOT NULL,
	"sealed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Zincirleme kayıt yalnızca eklenir: UPDATE, DELETE ve TRUNCATE reddedilir.
CREATE OR REPLACE FUNCTION daily_seals_reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'daily_seals append-only: % işlemine izin verilmez', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER daily_seals_no_update_delete
  BEFORE UPDATE OR DELETE ON daily_seals
  FOR EACH ROW EXECUTE FUNCTION daily_seals_reject_change();
--> statement-breakpoint
CREATE TRIGGER daily_seals_no_truncate
  BEFORE TRUNCATE ON daily_seals
  FOR EACH STATEMENT EXECUTE FUNCTION daily_seals_reject_change();
