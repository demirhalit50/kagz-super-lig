ALTER TABLE "club_kit_images" ADD COLUMN "side" text DEFAULT 'front' NOT NULL;--> statement-breakpoint
ALTER TABLE "club_kit_images" DROP CONSTRAINT "club_kit_images_club_id_kind_pk";--> statement-breakpoint
ALTER TABLE "club_kit_images" ADD CONSTRAINT "club_kit_images_club_id_kind_side_pk" PRIMARY KEY("club_id","kind","side");--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kit_home_back_image" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "kit_away_back_image" integer;
