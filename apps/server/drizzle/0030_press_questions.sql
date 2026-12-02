CREATE TABLE "press_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fixture_id" uuid NOT NULL,
	"club_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"template" integer NOT NULL,
	"text" text NOT NULL,
	"options" jsonb NOT NULL,
	"tone" text,
	"delta" integer,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "press_questions" ADD CONSTRAINT "press_questions_fixture_id_fixtures_id_fk" FOREIGN KEY ("fixture_id") REFERENCES "public"."fixtures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "press_questions" ADD CONSTRAINT "press_questions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "press_questions_slot" ON "press_questions" USING btree ("fixture_id","club_id","position");