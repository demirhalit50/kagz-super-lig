import {
  ApiRequestError,
  formatMatchMinute,
  type Club,
  type GoalCandidate,
  type GoalOfWeek,
  type GoalOfWeekWinner,
} from "@kagz/shared";
import { Check, Lock, PlayCircle, Trophy, Vote, Box } from "lucide-react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  voting_closed: "Oylama kapandı.",
  own_club_goal: "Kendi takımının golüne oy veremezsin.",
  not_candidate: "Bu gol artık aday değil.",
};

export function voteErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError && ERRORS[err.code]) return ERRORS[err.code]!;
  return "Oy verilemedi. Tekrar dene.";
}

const day = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
/** Haftanın günü ("14 Ara") ya da aralığı ("16 – 17 Ara"; oyun haftası bir lig maç günüdür). */
export const weekRange = (g: Pick<GoalOfWeek, "from" | "to">) =>
  g.from === g.to
    ? day.format(new Date(g.from))
    : `${day.format(new Date(g.from))} – ${day.format(new Date(g.to))}`;

/** Golün tekrarına bağlantı: golden biraz önce başlar. */
export const goalReplayLink = (c: Pick<GoalCandidate, "fixtureId" | "t">) =>
  `/matches/${c.fixtureId}?t=${Math.max(0, Math.floor(c.t) - 12)}`;

/** 3D gol tekrarı (Faz 8): golün maç saatiyle açılır. */
export const goal3dLink = (c: Pick<GoalCandidate, "fixtureId" | "t">) =>
  `/matches/${c.fixtureId}/3d?t=${c.t}`;

/** "Golü izle" ve "3D izle" bağlantıları (haftanın golü ve Puskás adayları). */
export function GoalWatchLinks({ goal }: { goal: Pick<GoalCandidate, "fixtureId" | "t"> }) {
  const cls =
    "inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-home hover:bg-surface-2";
  return (
    <>
      <Link to={goalReplayLink(goal)} className={cls}>
        <PlayCircle className="size-4" aria-hidden /> Golü izle
      </Link>
      <Link to={goal3dLink(goal)} className={cls}>
        <Box className="size-4" aria-hidden /> 3D izle
      </Link>
    </>
  );
}

function CandidateCard({
  c,
  rank,
  week,
  clubs,
  ownClubId,
  voting,
  onVote,
}: {
  c: GoalCandidate;
  rank: number;
  week: GoalOfWeek;
  clubs: Map<string, Club>;
  ownClubId: string | null;
  voting: boolean;
  onVote: (id: string) => void;
}) {
  const club = clubs.get(c.clubId);
  const opp = clubs.get(c.opponentClubId);
  const open = week.status === "open";
  const mine = week.myVoteId === c.id;
  const own = c.clubId === ownClubId;
  const winner = week.winnerId === c.id;
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border bg-surface p-3",
        winner ? "border-warning" : mine ? "border-home" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="w-5 shrink-0 pt-1 text-center font-display font-bold text-muted">
          {rank}
        </span>
        {club && <ClubBadge club={club} size="sm" />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{c.playerName}</p>
          <p className="truncate text-xs text-muted">
            {formatMatchMinute(c)} · {opp ? `Rakip: ${opp.name}` : ""}
            {c.competition === "cup" ? " · Kupa" : ""}
          </p>
          {c.assistName && <p className="truncate text-xs text-muted">Asist: {c.assistName}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-display text-lg font-bold tabular-nums">{c.difficulty}</p>
          <p className="text-[11px] text-muted">zorluk</p>
        </div>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-2"
        aria-hidden
        title={`Zorluk ${c.difficulty}`}
      >
        <div className="h-full rounded-full bg-home" style={{ width: `${c.difficulty}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <GoalWatchLinks goal={c} />
        <span className="flex-1" />
        {winner && (
          <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-2 py-1 text-xs font-semibold text-warning">
            <Trophy className="size-3.5" aria-hidden /> Kazanan
          </span>
        )}
        {c.votes !== null && <span className="text-sm tabular-nums text-muted">{c.votes} oy</span>}
        {open &&
          (own ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Lock className="size-3.5" aria-hidden /> Kendi golün
            </span>
          ) : mine ? (
            <span className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-home">
              <Check className="size-4" aria-hidden /> Oyun burada
            </span>
          ) : (
            <Button
              variant="outline"
              className="h-11"
              disabled={voting}
              onClick={() => onVote(c.id)}
              aria-label={`Oy ver: ${c.playerName}, ${c.minute}. dakika`}
            >
              <Vote /> Oy ver
            </Button>
          ))}
      </div>
    </li>
  );
}

/** Haftanın adayları ve oylama. */
export function GoalOfWeekCard({
  week,
  clubs,
  ownClubId,
  voting,
  error,
  onVote,
}: {
  week: GoalOfWeek;
  clubs: Map<string, Club>;
  ownClubId: string | null;
  voting: boolean;
  error: string | null;
  onVote: (id: string) => void;
}) {
  const open = week.status === "open";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {week.week}. hafta · {weekRange(week)}
        </CardTitle>
        <p className="text-sm text-muted">
          {open
            ? week.closesAt
              ? `Oylama açık · ${formatKickoff(week.closesAt)} kapanır`
              : "Oylama açık"
            : `Oylama kapandı · toplam ${week.totalVotes ?? 0} oy`}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {week.candidates.length === 0 ? (
          <p className="text-sm text-muted">Bu hafta aday olabilecek gol yok.</p>
        ) : (
          <ol aria-label="Adaylar" className="flex flex-col gap-2">
            {week.candidates.map((c, i) => (
              <CandidateCard
                key={c.id}
                c={c}
                rank={i + 1}
                week={week}
                clubs={clubs}
                ownClubId={ownClubId}
                voting={voting}
                onVote={onVote}
              />
            ))}
          </ol>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <p className="text-xs text-muted">
          Adaylar haftanın lig ve kupa maçlarındaki zorluk puanı en yüksek goller (penaltı ve kendi
          kalesine gol hariç). Haftada 1 oyun var, oylama kapanana kadar değiştirebilirsin; kendi
          takımının golüne oy veremezsin. {open && "Oylar kapanınca açıklanır. "}Eşitlikte zorluk
          puanı yüksek gol kazanır.
        </p>
      </CardContent>
    </Card>
  );
}

/** Sezonun haftalık kazananları (Puskás adayları). */
export function GoalOfWeekWinners({
  winners,
  clubs,
}: {
  winners: GoalOfWeekWinner[];
  clubs: Map<string, Club>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sezonun kazananları</CardTitle>
        <p className="text-sm text-muted">
          Sezon sonu{" "}
          <Link to="/awards" className="text-home underline">
            Puskás ödülünün
          </Link>{" "}
          adayları bunlardır.
        </p>
      </CardHeader>
      <CardContent>
        {winners.length === 0 ? (
          <p className="text-sm text-muted">Henüz kapanmış oylama yok.</p>
        ) : (
          <ul aria-label="Kazananlar" className="flex flex-col gap-1">
            {winners.map((w) => {
              const club = clubs.get(w.candidate.clubId);
              return (
                <li key={`${w.season}-${w.week}`}>
                  <Link
                    to={goalReplayLink(w.candidate)}
                    className="flex min-h-11 items-center gap-2 rounded-md px-1 hover:bg-surface-2"
                  >
                    <span className="w-14 shrink-0 text-xs text-muted">{w.week}. hafta</span>
                    {club && <ClubBadge club={club} size="sm" />}
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {w.candidate.playerName}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted">
                      {w.candidate.votes ?? 0} oy
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Oyuncu profili: bu sezon kazandığı haftanın golleri. */
export function PlayerGoalOfWeekAwards({ winners }: { winners: GoalOfWeekWinner[] }) {
  if (winners.length === 0) return null;
  return (
    <ul aria-label="Haftanın golü ödülleri" className="flex flex-wrap gap-2">
      {winners.map((w) => (
        <li key={`${w.season}-${w.week}`}>
          <Link
            to={goalReplayLink(w.candidate)}
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-3 text-sm text-warning"
          >
            <Trophy className="size-4" aria-hidden /> {w.week}. haftanın golü
          </Link>
        </li>
      ))}
    </ul>
  );
}
