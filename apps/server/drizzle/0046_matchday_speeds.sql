CREATE TABLE "matchday_speeds" (
	"day" date PRIMARY KEY NOT NULL,
	"speed" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "matchday_speeds" ADD CONSTRAINT "matchday_speeds_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;