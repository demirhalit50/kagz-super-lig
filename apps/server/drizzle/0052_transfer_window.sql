DROP INDEX "auctions_season_kind";--> statement-breakpoint
ALTER TABLE "auctions" ADD COLUMN "closed_early_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "auctions_season_kind_idx" ON "auctions" USING btree ("season","kind");