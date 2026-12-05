ALTER TABLE "players" ADD COLUMN "injured_until" timestamp with time zone;--> statement-breakpoint
-- Sakatlık zamanla (Halit kararı, 2026-12-06): canlı ligdeki eski maç sayaçları bir kerelik güne
-- çevrilir (maç başına 3 gün, `injury.daysPerMatch` varsayılanı).
UPDATE "players" SET "injured_until" = now() + "injured_matches" * interval '3 days', "injured_matches" = 0 WHERE "injured_matches" > 0;
