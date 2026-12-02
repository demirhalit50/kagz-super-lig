CREATE TABLE "coach_bids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coach_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auction_id" uuid NOT NULL,
	"coach_id" uuid NOT NULL,
	"base_price" bigint NOT NULL,
	"salary" bigint NOT NULL,
	"contract_seasons" integer NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"winner_club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coaches" ADD COLUMN "first_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "coaches" ADD COLUMN "last_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "coaches" SET "first_name" = split_part("name", ' ', 1), "last_name" = CASE WHEN position(' ' in "name") > 0 THEN substring("name" from position(' ' in "name") + 1) ELSE "name" END;--> statement-breakpoint
ALTER TABLE "coaches" ALTER COLUMN "first_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "coaches" ALTER COLUMN "last_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "coach_bids" ADD CONSTRAINT "coach_bids_lot_id_coach_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."coach_lots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_bids" ADD CONSTRAINT "coach_bids_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_lots" ADD CONSTRAINT "coach_lots_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_lots" ADD CONSTRAINT "coach_lots_coach_id_coaches_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."coaches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_lots" ADD CONSTRAINT "coach_lots_winner_club_id_clubs_id_fk" FOREIGN KEY ("winner_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_bids_lot_idx" ON "coach_bids" USING btree ("lot_id","amount");--> statement-breakpoint
CREATE UNIQUE INDEX "coach_lots_auction_coach" ON "coach_lots" USING btree ("auction_id","coach_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coaches_club" ON "coaches" USING btree ("club_id");--> statement-breakpoint
ALTER TABLE "coaches" DROP COLUMN "name";