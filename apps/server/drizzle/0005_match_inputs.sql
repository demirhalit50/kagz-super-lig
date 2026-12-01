CREATE TABLE "match_inputs" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"input" jsonb NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fixtures" ADD COLUMN "input_hash" text;--> statement-breakpoint
ALTER TABLE "match_inputs" ADD CONSTRAINT "match_inputs_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;