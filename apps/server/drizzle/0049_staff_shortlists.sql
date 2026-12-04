CREATE TYPE "public"."staff_kind" AS ENUM('coach', 'scout');--> statement-breakpoint
ALTER TYPE "public"."facility_type" ADD VALUE 'scoutNetwork';--> statement-breakpoint
CREATE TABLE "staff_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"kind" "staff_kind" NOT NULL,
	"slot" integer NOT NULL,
	"coach_id" uuid,
	"salary" bigint NOT NULL,
	"signing_fee" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_shortlists" (
	"club_id" uuid NOT NULL,
	"kind" "staff_kind" NOT NULL,
	"generation" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"signed_at" timestamp with time zone,
	CONSTRAINT "staff_shortlists_club_id_kind_pk" PRIMARY KEY("club_id","kind")
);
--> statement-breakpoint
ALTER TABLE "coaches" ADD COLUMN "free_since_season" integer;--> statement-breakpoint
ALTER TABLE "coaches" ADD COLUMN "last_club_id" uuid;--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD CONSTRAINT "staff_candidates_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_candidates" ADD CONSTRAINT "staff_candidates_coach_id_coaches_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."coaches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_shortlists" ADD CONSTRAINT "staff_shortlists_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_candidates_coach" ON "staff_candidates" USING btree ("coach_id");--> statement-breakpoint
CREATE INDEX "staff_candidates_club" ON "staff_candidates" USING btree ("club_id","kind");--> statement-breakpoint
ALTER TABLE "coaches" ADD CONSTRAINT "coaches_last_club_id_clubs_id_fk" FOREIGN KEY ("last_club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Antrenör açık artırması kalkıyor: kulübü olmayan antrenörler (kovulan, sözleşmesi biten, havuzda kalan) serbest antrenör sayılır ve aday listelerine çıkabilir.
UPDATE "coaches" SET "free_since_season" = (SELECT coalesce(max("season"), 1) FROM "fixtures") WHERE "club_id" IS NULL;
