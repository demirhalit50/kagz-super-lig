ALTER TABLE "scout_bids" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scout_lots" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "scout_bids" CASCADE;--> statement-breakpoint
DROP TABLE "scout_lots" CASCADE;--> statement-breakpoint
ALTER TABLE "scouts" ADD COLUMN "free_since_season" integer;--> statement-breakpoint
ALTER TABLE "scouts" ADD COLUMN "last_club_id" uuid;--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD COLUMN "scout_id" uuid;--> statement-breakpoint
ALTER TABLE "scouts" ADD CONSTRAINT "scouts_last_club_id_clubs_id_fk" FOREIGN KEY ("last_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD CONSTRAINT "staff_candidates_scout_id_scouts_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."scouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_candidates_scout" ON "staff_candidates" USING btree ("scout_id");--> statement-breakpoint
-- Avcı açık artırması kalktı: kulüpsüz avcılar (gönderilen, sözleşmesi biten, havuzda kalan) serbest avcı olur ve aday listelerine çıkabilir.
UPDATE "scouts" SET "free_since_season" = COALESCE((SELECT max("season") FROM "fixtures"), 1) WHERE "club_id" IS NULL;
