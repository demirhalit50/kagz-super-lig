CREATE TABLE "club_songs" (
	"club_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"preset_id" text,
	"mp3" "bytea",
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_songs_club_id_kind_pk" PRIMARY KEY("club_id","kind")
);
--> statement-breakpoint
ALTER TABLE "club_songs" ADD CONSTRAINT "club_songs_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;