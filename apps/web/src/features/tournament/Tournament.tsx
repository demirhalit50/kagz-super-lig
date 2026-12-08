import {
  TOURNAMENT_CANCEL_LABELS,
  TOURNAMENT_ROUND_LABELS,
  tournamentRounds,
  type Club,
  type Tournament,
  type TournamentTie,
} from "@kagz/shared";
import { Check, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

const card = "rounded-lg border border-border bg-surface p-3";

export const STATUS_TEXT: Record<Tournament["status"], string> = {
  open: "Kayıt açık",
  drawn: "Oynanıyor",
  finished: "Bitti",
  cancelled: "Oynanmadı",
};

function ClubName({ club, bold }: { club: Club | undefined; bold?: boolean }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", bold && "font-semibold")}>
      {club && <ClubBadge club={club} size="sm" />}
      <span className="truncate">{club?.shortName ?? "?"}</span>
    </span>
  );
}

function TieRow({ tie, clubs }: { tie: TournamentTie; clubs: Map<string, Club> }) {
  const score = tie.score;
  const side = (id: string, goals: number | undefined, pens: number | undefined) => (
    <div className="flex items-center justify-between gap-2">
      <ClubName club={clubs.get(id)} bold={tie.winnerClubId === id} />
      <span className="shrink-0 tabular-nums">
        {goals ?? "–"}
        {pens !== undefined && <span className="text-xs text-muted"> ({pens})</span>}
      </span>
    </div>
  );
  return (
    <li>
      <Link
        to={`/matches/${tie.fixtureId}`}
        className="flex min-h-11 flex-col gap-1 rounded-md bg-surface-2 px-2 py-1.5 text-sm"
      >
        {side(tie.homeClubId, score?.home, tie.penalties?.home)}
        {side(tie.awayClubId, score?.away, tie.penalties?.away)}
        <span className="text-[11px] text-muted">
          {tie.status === "live"
            ? "Canlı: izle"
            : score
              ? tie.penalties
                ? "Penaltılarla"
                : "Bitti"
              : formatKickoff(tie.scheduledAt)}
        </span>
      </Link>
    </li>
  );
}

/** Eşleşme tablosu: tur tur, oluşmamış eşleşmeler "Bekleniyor". */
export function Bracket({
  tournament,
  clubs,
}: {
  tournament: Tournament;
  clubs: Map<string, Club>;
}) {
  if (!tournament.size) return null;
  return (
    <section aria-label="Eşleşme tablosu" className="flex flex-col gap-3">
      {tournamentRounds(tournament.size).map((round, ri) => {
        const ties = tournament.ties.filter((t) => t.round === round);
        const expected = tournament.size! / 2 ** (ri + 1);
        return (
          <div key={round} className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{TOURNAMENT_ROUND_LABELS[round]}</h3>
            <ul className="grid gap-1.5 sm:grid-cols-2" aria-label={TOURNAMENT_ROUND_LABELS[round]}>
              {ties.map((t) => (
                <TieRow key={t.id} tie={t} clubs={clubs} />
              ))}
              {Array.from({ length: Math.max(0, expected - ties.length) }, (_, i) => (
                <li
                  key={`bos-${i}`}
                  className="flex min-h-11 items-center rounded-md border border-dashed border-border px-2 text-sm text-muted"
                >
                  Bekleniyor
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** Şampiyon ve finalist satırı. */
export function Podium({
  tournament,
  clubs,
}: {
  tournament: Tournament;
  clubs: Map<string, Club>;
}) {
  if (tournament.status === "cancelled") {
    return (
      <p className="text-sm text-muted">
        Oynanmadı:{" "}
        {tournament.cancelReason ? TOURNAMENT_CANCEL_LABELS[tournament.cancelReason] : "—"}
      </p>
    );
  }
  if (!tournament.championClubId) return null;
  return (
    <div className={cn(card, "flex flex-col gap-1 text-sm")}>
      <span className="flex items-center gap-2">
        <Badge variant="warning">Şampiyon</Badge>
        <ClubName club={clubs.get(tournament.championClubId)} bold />
      </span>
      {tournament.runnerUpClubId && (
        <span className="flex items-center gap-2 text-muted">
          <Badge variant="outline">Finalist</Badge>
          <ClubName club={clubs.get(tournament.runnerUpClubId)} />
        </span>
      )}
    </div>
  );
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface DrawCheck {
  seedOk: boolean;
  orderOk: boolean;
  drawSeed: string;
}

/**
 * Kura doğrulama (shared `tournament.ts` tarifi): tohumun özeti baştan yayımlanan özetle aynı mı,
 * turnuvaya girenlerin eşleşme sırası tohumdan yeniden hesaplanınca aynı mı. Tarayıcıda hesaplanır.
 */
export async function checkDraw(t: Tournament): Promise<DrawCheck | null> {
  if (!t.seed) return null;
  const seedOk = (await sha256(t.seed)) === t.seedHash;
  const entrants = t.entrants.map((e) => e.clubId).sort();
  const drawSeed = await sha256(
    ["kagz-tournament-draw:v1", t.startsAt, entrants.join(","), t.seed].join("|"),
  );
  const keyed = await Promise.all(
    t.participantClubIds.map(async (id) => ({
      id,
      key: await sha256(`${drawSeed}:bracket:${id}`),
    })),
  );
  const order = keyed
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1))
    .map((x) => x.id);
  const orderOk = order.join(",") === t.participantClubIds.join(",");
  return { seedOk, orderOk, drawSeed };
}

export function DrawVerification({ tournament }: { tournament: Tournament }) {
  const [result, setResult] = useState<DrawCheck | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section aria-label="Kura doğrulama" className={cn(card, "flex flex-col gap-2 text-sm")}>
      <h3 className="flex items-center gap-1.5 font-semibold">
        <ShieldCheck className="size-4 text-home" aria-hidden /> Kura doğrulama
      </h3>
      <p className="text-xs text-muted">
        Kura tohumunun özeti turnuva açılırken yayımlanır; tohum kayıt kapanınca açıklanır. Kimse
        girip çıkarak kurayı seçemez.
      </p>
      <p className="text-xs break-all">
        <span className="text-muted">Özet: </span>
        <span className="font-mono">{tournament.seedHash}</span>
      </p>
      {tournament.seed ? (
        <>
          <p className="text-xs break-all">
            <span className="text-muted">Tohum: </span>
            <span className="font-mono">{tournament.seed}</span>
          </p>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void checkDraw(tournament)
                .then(setResult)
                .finally(() => setBusy(false));
            }}
          >
            Kurayı doğrula
          </Button>
          {result && (
            <ul className="flex flex-col gap-1" aria-label="Doğrulama sonucu">
              <CheckLine ok={result.seedOk} text="Tohumun özeti yayımlanan özetle aynı" />
              <CheckLine ok={result.orderOk} text="Eşleşme sırası tohumdan yeniden hesaplandı" />
            </ul>
          )}
        </>
      ) : (
        <p className="text-xs text-muted">Tohum kayıt kapanınca açıklanacak.</p>
      )}
    </section>
  );
}

function CheckLine({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={cn("flex items-center gap-1.5", ok ? "text-success" : "text-danger")}>
      {ok ? <Check className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
      {ok ? text : `${text}: TUTMADI`}
    </li>
  );
}
