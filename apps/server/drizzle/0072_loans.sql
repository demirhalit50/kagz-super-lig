CREATE TABLE "loan_matches" (
	"loan_id" uuid NOT NULL,
	"fixture_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loan_matches_loan_id_fixture_id_pk" PRIMARY KEY("loan_id","fixture_id")
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"season" integer NOT NULL,
	"plan" text NOT NULL,
	"principal" bigint NOT NULL,
	"total_due" bigint NOT NULL,
	"remaining" bigint NOT NULL,
	"overdue" bigint DEFAULT 0 NOT NULL,
	"installment" bigint DEFAULT 0 NOT NULL,
	"term_matches" integer NOT NULL,
	"due_after_matches" integer NOT NULL,
	"grace_matches" integer NOT NULL,
	"penalty_points" integer NOT NULL,
	"matches_played" integer DEFAULT 0 NOT NULL,
	"penalties" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"repaid_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "point_deductions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season" integer NOT NULL,
	"club_id" uuid NOT NULL,
	"points" integer NOT NULL,
	"round" integer NOT NULL,
	"reason" text NOT NULL,
	"loan_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "loan_matches" ADD CONSTRAINT "loan_matches_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_deductions" ADD CONSTRAINT "point_deductions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_deductions" ADD CONSTRAINT "point_deductions_loan_id_loans_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loans_one_active" ON "loans" USING btree ("club_id") WHERE "loans"."status" = 'active';--> statement-breakpoint
CREATE INDEX "point_deductions_season_idx" ON "point_deductions" USING btree ("season","club_id");