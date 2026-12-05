CREATE TABLE "attribute_training" (
	"player_id" uuid PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"attribute" text NOT NULL,
	"points" integer NOT NULL,
	"progress" double precision DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attribute_training_results" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"club_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"attribute" text NOT NULL,
	"outcome" text NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attribute_training" ADD CONSTRAINT "attribute_training_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_training" ADD CONSTRAINT "attribute_training_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_training_results" ADD CONSTRAINT "attribute_training_results_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribute_training_results" ADD CONSTRAINT "attribute_training_results_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attribute_training_club_idx" ON "attribute_training" USING btree ("club_id");--> statement-breakpoint
CREATE INDEX "attribute_training_results_club_idx" ON "attribute_training_results" USING btree ("club_id","id");