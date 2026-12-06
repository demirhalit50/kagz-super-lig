ALTER TYPE "public"."staff_kind" ADD VALUE 'analyst';--> statement-breakpoint
CREATE TABLE "analysts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"age" integer NOT NULL,
	"attributes" jsonb NOT NULL,
	"salary" bigint DEFAULT 0 NOT NULL,
	"contract_until_season" integer,
	"free_since_season" integer,
	"last_club_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD COLUMN "analyst_id" uuid;--> statement-breakpoint
ALTER TABLE "analysts" ADD CONSTRAINT "analysts_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analysts" ADD CONSTRAINT "analysts_last_club_id_clubs_id_fk" FOREIGN KEY ("last_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "analysts_club" ON "analysts" USING btree ("club_id");--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD CONSTRAINT "staff_candidates_analyst_id_analysts_id_fk" FOREIGN KEY ("analyst_id") REFERENCES "public"."analysts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_candidates_analyst" ON "staff_candidates" USING btree ("analyst_id");