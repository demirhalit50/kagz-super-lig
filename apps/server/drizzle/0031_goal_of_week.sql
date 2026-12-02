CREATE TABLE "goal_of_week_results" (
	"season" integer NOT NULL,
	"week" integer NOT NULL,
	"week_from" text NOT NULL,
	"candidates" jsonb NOT NULL,
	"winner_id" text,
	"total_votes" integer NOT NULL,
	"closes_at" timestamp with time zone,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_of_week_results_season_week_pk" PRIMARY KEY("season","week")
);
--> statement-breakpoint
CREATE TABLE "goal_of_week_votes" (
	"season" integer NOT NULL,
	"week" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"candidate_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goal_of_week_votes_season_week_user_id_pk" PRIMARY KEY("season","week","user_id")
);
--> statement-breakpoint
ALTER TABLE "goal_of_week_votes" ADD CONSTRAINT "goal_of_week_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;