CREATE TABLE "seasons" (
	"season" integer PRIMARY KEY NOT NULL,
	"starts_on" date NOT NULL,
	"draw_seed" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
