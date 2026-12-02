CREATE TABLE "club_defenses" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"shield_until" timestamp with time zone,
	"mirror_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "trolls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"author_id" uuid NOT NULL,
	"target_club_id" uuid NOT NULL,
	"player_id" uuid,
	"text" text NOT NULL,
	"extra" text,
	"anonymous" boolean NOT NULL,
	"reflected" boolean DEFAULT false NOT NULL,
	"removed_at" timestamp with time zone,
	"news_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_defenses" ADD CONSTRAINT "club_defenses_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trolls" ADD CONSTRAINT "trolls_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trolls" ADD CONSTRAINT "trolls_target_club_id_clubs_id_fk" FOREIGN KEY ("target_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trolls" ADD CONSTRAINT "trolls_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trolls" ADD CONSTRAINT "trolls_news_id_news_id_fk" FOREIGN KEY ("news_id") REFERENCES "public"."news"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trolls_target_idx" ON "trolls" USING btree ("target_club_id","ends_at");--> statement-breakpoint
CREATE INDEX "trolls_author_idx" ON "trolls" USING btree ("author_id","created_at");--> statement-breakpoint
CREATE INDEX "trolls_news_idx" ON "trolls" USING btree ("news_id");