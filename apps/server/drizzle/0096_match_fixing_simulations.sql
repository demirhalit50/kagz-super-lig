CREATE TABLE "match_fixing_simulations" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"runs" integer NOT NULL,
	"clubs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "match_fixing_simulations" ADD CONSTRAINT "match_fixing_simulations_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_fixing_simulations_status" ON "match_fixing_simulations" USING btree ("status","requested_at");