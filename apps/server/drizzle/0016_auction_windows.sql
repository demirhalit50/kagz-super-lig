CREATE TABLE "auction_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auction_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"seller_club_id" uuid,
	"base_price" bigint NOT NULL,
	"salary" bigint NOT NULL,
	"contract_seasons" integer NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"winner_club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auctions" DROP CONSTRAINT "auctions_player_id_players_id_fk";
--> statement-breakpoint
ALTER TABLE "auctions" DROP CONSTRAINT "auctions_coach_id_coaches_id_fk";
--> statement-breakpoint
ALTER TABLE "auctions" DROP CONSTRAINT "auctions_seller_club_id_clubs_id_fk";
--> statement-breakpoint
ALTER TABLE "bids" DROP CONSTRAINT "bids_auction_id_auctions_id_fk";
--> statement-breakpoint
DROP INDEX "bids_auction_idx";--> statement-breakpoint
ALTER TABLE "auctions" ADD COLUMN "season" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "auctions" ADD COLUMN "kind" text NOT NULL;--> statement-breakpoint
ALTER TABLE "bids" ADD COLUMN "lot_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "salary" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "contract_until_season" integer;--> statement-breakpoint
ALTER TABLE "auction_lots" ADD CONSTRAINT "auction_lots_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auction_lots" ADD CONSTRAINT "auction_lots_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auction_lots" ADD CONSTRAINT "auction_lots_seller_club_id_clubs_id_fk" FOREIGN KEY ("seller_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auction_lots" ADD CONSTRAINT "auction_lots_winner_club_id_clubs_id_fk" FOREIGN KEY ("winner_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auction_lots_auction_player" ON "auction_lots" USING btree ("auction_id","player_id");--> statement-breakpoint
CREATE INDEX "auction_lots_player_idx" ON "auction_lots" USING btree ("player_id");--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_lot_id_auction_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."auction_lots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auctions_season_kind" ON "auctions" USING btree ("season","kind");--> statement-breakpoint
CREATE INDEX "bids_lot_idx" ON "bids" USING btree ("lot_id","amount");--> statement-breakpoint
ALTER TABLE "auctions" DROP COLUMN "window";--> statement-breakpoint
ALTER TABLE "auctions" DROP COLUMN "player_id";--> statement-breakpoint
ALTER TABLE "auctions" DROP COLUMN "coach_id";--> statement-breakpoint
ALTER TABLE "auctions" DROP COLUMN "seller_club_id";--> statement-breakpoint
ALTER TABLE "auctions" DROP COLUMN "base_price";--> statement-breakpoint
ALTER TABLE "bids" DROP COLUMN "auction_id";