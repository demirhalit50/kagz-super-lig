CREATE TABLE "troll_replies" (
	"inbox_message_id" bigint PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"club_id" uuid,
	"text" text NOT NULL,
	"publish" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "troll_replies" ADD CONSTRAINT "troll_replies_inbox_message_id_inbox_messages_id_fk" FOREIGN KEY ("inbox_message_id") REFERENCES "public"."inbox_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troll_replies" ADD CONSTRAINT "troll_replies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "troll_replies" ADD CONSTRAINT "troll_replies_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;