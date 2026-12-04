CREATE TABLE "club_sponsors" (
	"season" integer NOT NULL,
	"club_id" uuid NOT NULL,
	"strength_rank" integer NOT NULL,
	"offers" jsonb NOT NULL,
	"chosen_kind" text,
	"chosen_at" timestamp with time zone,
	"auto" boolean DEFAULT false NOT NULL,
	"result_position" integer,
	"result_met" boolean,
	"result_paid" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_sponsors_season_club_id_pk" PRIMARY KEY("season","club_id")
);
--> statement-breakpoint
ALTER TABLE "club_sponsors" ADD CONSTRAINT "club_sponsors_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;