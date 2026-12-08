CREATE TABLE "friendly_wagers" (
	"friendly_id" uuid PRIMARY KEY NOT NULL,
	"amount" integer NOT NULL,
	"week" text NOT NULL,
	"proposer_user_id" uuid NOT NULL,
	"receiver_user_id" uuid,
	"outcome" text,
	"winner_club_id" uuid,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "friendly_wagers" ADD CONSTRAINT "friendly_wagers_friendly_id_friendlies_id_fk" FOREIGN KEY ("friendly_id") REFERENCES "public"."friendlies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendly_wagers" ADD CONSTRAINT "friendly_wagers_proposer_user_id_users_id_fk" FOREIGN KEY ("proposer_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendly_wagers" ADD CONSTRAINT "friendly_wagers_receiver_user_id_users_id_fk" FOREIGN KEY ("receiver_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendly_wagers" ADD CONSTRAINT "friendly_wagers_winner_club_id_clubs_id_fk" FOREIGN KEY ("winner_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friendly_wagers_week_idx" ON "friendly_wagers" USING btree ("week");--> statement-breakpoint
CREATE INDEX "friendly_wagers_open_idx" ON "friendly_wagers" USING btree ("settled_at");