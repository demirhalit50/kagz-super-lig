CREATE TABLE "club_mascot_images" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"png" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "slogan" text;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "mascot" jsonb;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "mascot_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "mascot_changed_season" integer;--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "mascot_free_next" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "club_mascot_images" ADD CONSTRAINT "club_mascot_images_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;