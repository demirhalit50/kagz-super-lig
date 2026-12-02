CREATE TABLE "big_moments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"fixture_id" uuid,
	"season" integer NOT NULL,
	"kind" text NOT NULL,
	"importance" real NOT NULL,
	"chance" real NOT NULL,
	"gain" integer NOT NULL,
	"potential_before" integer NOT NULL,
	"potential_after" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "news" DROP CONSTRAINT "news_club_id_clubs_id_fk";
--> statement-breakpoint
ALTER TABLE "news" DROP CONSTRAINT "news_player_id_players_id_fk";
--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "author" text DEFAULT 'Lig yönetimi' NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "source" text DEFAULT 'system' NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "fixture_id" uuid;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "club_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "player_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "big_moments" ADD CONSTRAINT "big_moments_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "big_moments" ADD CONSTRAINT "big_moments_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "big_moments_player_idx" ON "big_moments" USING btree ("player_id");--> statement-breakpoint
ALTER TABLE "news" ADD CONSTRAINT "news_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "news_created_idx" ON "news" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "news" DROP COLUMN "club_id";--> statement-breakpoint
ALTER TABLE "news" DROP COLUMN "player_id";