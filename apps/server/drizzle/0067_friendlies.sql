CREATE TABLE "friendlies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposer_club_id" uuid NOT NULL,
	"receiver_club_id" uuid NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"fixture_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "friendlies" ADD CONSTRAINT "friendlies_proposer_club_id_clubs_id_fk" FOREIGN KEY ("proposer_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendlies" ADD CONSTRAINT "friendlies_receiver_club_id_clubs_id_fk" FOREIGN KEY ("receiver_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendlies" ADD CONSTRAINT "friendlies_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friendlies_proposer_idx" ON "friendlies" USING btree ("proposer_club_id","status");--> statement-breakpoint
CREATE INDEX "friendlies_receiver_idx" ON "friendlies" USING btree ("receiver_club_id","status");