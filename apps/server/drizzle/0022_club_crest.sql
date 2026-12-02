CREATE TABLE "club_crest_images" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"png" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "crest" jsonb;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "crest_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "crest_changed_season" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "crest_free_next" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "club_crest_images" ADD CONSTRAINT "club_crest_images_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;