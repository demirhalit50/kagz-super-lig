CREATE TABLE "player_loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"owner_club_id" uuid NOT NULL,
	"borrower_club_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"from_squad" "squad_type" NOT NULL,
	"owner_salary" bigint DEFAULT 0 NOT NULL,
	"owner_contract_until_season" integer,
	"trade_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"returned_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "loan_from_club_id" uuid;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "loan_until_season" integer;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "kind" text DEFAULT 'trade' NOT NULL;--> statement-breakpoint
ALTER TABLE "player_loans" ADD CONSTRAINT "player_loans_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_loans" ADD CONSTRAINT "player_loans_owner_club_id_clubs_id_fk" FOREIGN KEY ("owner_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_loans" ADD CONSTRAINT "player_loans_borrower_club_id_clubs_id_fk" FOREIGN KEY ("borrower_club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_loans" ADD CONSTRAINT "player_loans_trade_id_trades_id_fk" FOREIGN KEY ("trade_id") REFERENCES "public"."trades"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "player_loans_owner_idx" ON "player_loans" USING btree ("owner_club_id","returned_at");--> statement-breakpoint
CREATE INDEX "player_loans_borrower_idx" ON "player_loans" USING btree ("borrower_club_id","returned_at");--> statement-breakpoint
CREATE UNIQUE INDEX "player_loans_open_idx" ON "player_loans" USING btree ("player_id") WHERE "player_loans"."returned_at" is null;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_loan_from_club_id_clubs_id_fk" FOREIGN KEY ("loan_from_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;