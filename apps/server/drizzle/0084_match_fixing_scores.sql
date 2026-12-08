CREATE TABLE "match_fixing_scores" (
	"fixture_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"points" integer NOT NULL,
	"flagged" boolean NOT NULL,
	"signals" jsonb NOT NULL,
	"exceptions" jsonb NOT NULL,
	"played" jsonb NOT NULL,
	"best" jsonb NOT NULL,
	"tactic" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_fixing_scores_fixture_id_club_id_pk" PRIMARY KEY("fixture_id","club_id")
);
--> statement-breakpoint
ALTER TABLE "match_fixing_scores" ADD CONSTRAINT "match_fixing_scores_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_fixing_scores" ADD CONSTRAINT "match_fixing_scores_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_fixing_scores_points" ON "match_fixing_scores" USING btree ("points");