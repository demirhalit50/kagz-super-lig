CREATE TABLE "ai_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"month" text NOT NULL,
	"feature" text NOT NULL,
	"subject" text,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" double precision DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_requests_month_idx" ON "ai_requests" USING btree ("month");