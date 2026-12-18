CREATE TABLE "club_stadium_decor" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"decor" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"image" "bytea",
	"image_mime" text,
	"image_version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_decor" (
	"fixture_id" uuid PRIMARY KEY NOT NULL,
	"decor" jsonb NOT NULL,
	"frozen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_stadium_decor" ADD CONSTRAINT "club_stadium_decor_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_decor" ADD CONSTRAINT "match_decor_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;