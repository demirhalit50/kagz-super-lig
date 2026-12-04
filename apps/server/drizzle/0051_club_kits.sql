CREATE TABLE "club_kit_images" (
	"club_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"png" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_kit_images_club_id_kind_pk" PRIMARY KEY("club_id","kind")
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kits" jsonb;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kits_changed_season" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kits_free_next" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kit_home_image" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kit_away_image" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kit_image_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "club_kit_images" ADD CONSTRAINT "club_kit_images_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;