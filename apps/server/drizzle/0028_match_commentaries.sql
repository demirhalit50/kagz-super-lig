CREATE TABLE "match_commentaries" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"author" text,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_commentaries" ADD CONSTRAINT "match_commentaries_fixture_id_matches_fixture_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."matches"("fixture_id") ON DELETE cascade ON UPDATE no action;