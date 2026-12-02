CREATE TABLE "rivalry_entries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"season" integer NOT NULL,
	"club_low" uuid NOT NULL,
	"club_high" uuid NOT NULL,
	"fixture_id" uuid,
	"reason" text NOT NULL,
	"points" integer NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fixtures" ADD COLUMN "derby" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rivalry_entries" ADD CONSTRAINT "rivalry_entries_club_low_clubs_id_fk" FOREIGN KEY ("club_low") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rivalry_entries" ADD CONSTRAINT "rivalry_entries_club_high_clubs_id_fk" FOREIGN KEY ("club_high") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rivalry_entries" ADD CONSTRAINT "rivalry_entries_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rivalry_entries_pair" ON "rivalry_entries" USING btree ("season","club_low","club_high");