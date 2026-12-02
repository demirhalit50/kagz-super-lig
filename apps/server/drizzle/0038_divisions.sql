CREATE TABLE "season_divisions" (
	"season" integer NOT NULL,
	"club_id" uuid NOT NULL,
	"division" text NOT NULL,
	CONSTRAINT "season_divisions_season_club_id_pk" PRIMARY KEY("season","club_id")
);
--> statement-breakpoint
ALTER TABLE "fixtures" ADD COLUMN "division" text;--> statement-breakpoint
ALTER TABLE "season_divisions" ADD CONSTRAINT "season_divisions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;