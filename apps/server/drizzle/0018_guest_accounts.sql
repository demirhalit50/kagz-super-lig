ALTER TYPE "public"."user_role" ADD VALUE 'guest';--> statement-breakpoint
CREATE TABLE "favorite_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"club_id" uuid,
	"since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "role" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "favorite_club_id" uuid;--> statement-breakpoint
ALTER TABLE "favorite_history" ADD CONSTRAINT "favorite_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_history" ADD CONSTRAINT "favorite_history_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "favorite_history_user_idx" ON "favorite_history" USING btree ("user_id","since");