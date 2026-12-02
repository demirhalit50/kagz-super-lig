CREATE TABLE "award_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season" integer NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	"player_id" uuid NOT NULL,
	"club_id" uuid,
	"player_name" text NOT NULL,
	"age" integer NOT NULL,
	"matches" integer NOT NULL,
	"average_rating" real,
	"transfer_fee" bigint,
	"goal" jsonb,
	"winner" boolean DEFAULT false NOT NULL,
	"potential_gain" integer,
	"growth_gain" real
);
--> statement-breakpoint
CREATE TABLE "award_seasons" (
	"season" integer PRIMARY KEY NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"revealed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "award_votes" (
	"season" integer NOT NULL,
	"kind" text NOT NULL,
	"user_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "award_votes_season_kind_user_id_pk" PRIMARY KEY("season","kind","user_id")
);
--> statement-breakpoint
ALTER TABLE "award_candidates" ADD CONSTRAINT "award_candidates_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_candidates" ADD CONSTRAINT "award_candidates_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_votes" ADD CONSTRAINT "award_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_votes" ADD CONSTRAINT "award_votes_candidate_id_award_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."award_candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "award_candidates_slot" ON "award_candidates" USING btree ("season","kind","player_id");