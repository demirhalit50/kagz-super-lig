CREATE TABLE "manager_of_month" (
	"season" integer NOT NULL,
	"block" integer NOT NULL,
	"from_round" integer NOT NULL,
	"to_round" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"club_name" text NOT NULL,
	"points" integer NOT NULL,
	"goal_diff" integer NOT NULL,
	"goals_for" integer NOT NULL,
	"reward" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manager_of_month_season_block_pk" PRIMARY KEY("season","block")
);
--> statement-breakpoint
ALTER TABLE "manager_of_month" ADD CONSTRAINT "manager_of_month_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manager_of_month" ADD CONSTRAINT "manager_of_month_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manager_of_month_user" ON "manager_of_month" USING btree ("user_id");