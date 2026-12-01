import {
  ApiRequestError,
  AWARD_LABELS,
  BOOSTED_AWARDS,
  type Award,
  type AwardCandidate,
  type AwardKind,
  type AwardRules,
  type Club,
  type SeasonAwards,
} from "@kagz/shared";
import { Check, Crown, Lock, PlayCircle, Trash2, Trophy, Vote } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { goalReplayLink } from "@/features/goal-of-week/GoalOfWeek";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  voting_closed: "Oylama açık değil.",
  own_club_player: "Kendi takımının oyuncusuna oy veremezsin.",
  not_candidate: "Bu oyuncu aday değil.",
};

export function awardErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError && ERRORS[err.code]) return ERRORS[err.code]!;
  return "Oy verilemedi. Tekrar dene.";
}

const pct = (v: number) => `%${Math.round(v * 100)}`;
const dec = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/** Ödülün nasıl seçildiği (adayların kaynağı). */
export function awardDescription(kind: AwardKind, rules: AwardRules): string {
  switch (kind) {
    case "kurdondor":
      return `Sezonun oyuncusu. Adaylar: kulübünün lig maçlarına en az ${pct(rules.minMatchShare)} oranında çıkmış, maç puanı ortalaması en yüksek ${rules.candidates} oyuncu.`;
    case "puskas":
      return "Sezonun golü. Adaylar: sezonun haftanın golü kazananları.";
    case "youngPlayer":
      return `${rules.youngMaxAge} yaş ve altı, aynı ölçüyle en iyi ${rules.candidates} oyuncu.`;
    case "flop":
      return `En kötü transfer. Adaylar: bu sezon açık artırmada alınıp ödenen paraya göre en kötü oynayan ${rules.candidates} oyuncu.`;
  }
}

const ICONS: Record<AwardKind, ReactNode> = {
  kurdondor: <Crown className="size-5 text-warning" aria-hidden />,
  puskas: <PlayCircle className="size-5 text-home" aria-hidden />,
  youngPlayer: <Trophy className="size-5 text-success" aria-hidden />,
  flop: <Trash2 className="size-5 text-danger" aria-hidden />,
};

function statLine(c: AwardCandidate): string {
  const parts = [`${c.age} yaş`, `${c.matches} maç`];
  if (c.averageRating !== null) parts.push(`ort. ${dec(c.averageRating)}`);
  if (c.transferFee !== null) parts.push(formatMoney(c.transferFee));
  if (c.goal) parts.push(`${c.goal.week}. hafta, ${c.goal.minute}', zorluk ${c.goal.difficulty}`);
  return parts.join(" · ");
}

function CandidateRow({
  c,
  award,
  status,
  clubs,
  ownClubId,
  voting,
  onVote,
}: {
  c: AwardCandidate;
  award: Award;
  status: SeasonAwards["status"];
  clubs: Map<string, Club>;
  ownClubId: string | null;
  voting: boolean;
  onVote: (kind: AwardKind, id: string) => void;
}) {
  const club = clubs.get(c.clubId);
  const mine = award.myVoteId === c.id;
  const own = c.clubId === ownClubId;
  const winner = award.winnerId === c.id;
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-3",
        winner ? "border-warning bg-warning/10" : mine ? "border-home" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        {club && <ClubBadge club={club} size="sm" />}
        <div className="min-w-0 flex-1">
          <Link
            to={`/players/${c.playerId}`}
            className="flex min-h-11 items-center truncate font-semibold underline-offset-2 hover:underline"
          >
            {c.playerName}
          </Link>
          <p className="text-xs text-muted">{statLine(c)}</p>
        </div>
        {winner && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-warning/15 px-2 py-1 text-xs font-semibold text-warning">
            <Trophy className="size-3.5" aria-hidden /> Kazanan
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {c.goal && (
          <Link
            to={goalReplayLink(c.goal)}
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm text-home hover:bg-surface-2"
          >
            <PlayCircle className="size-4" aria-hidden /> Golü izle
          </Link>
        )}
        <span className="flex-1" />
        {c.votes !== null && <span className="text-sm tabular-nums text-muted">{c.votes} oy</span>}
        {status === "voting" &&
          (own ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Lock className="size-3.5" aria-hidden /> Kendi oyuncun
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
              onClick={() => onVote(award.kind, c.id)}
              aria-label={`${AWARD_LABELS[award.kind]} için oy ver: ${c.playerName}`}
            >
              <Vote /> Oy ver
            </Button>
          ))}
      </div>
    </li>
  );
}

export function AwardCard({
  award,
  data,
  clubs,
  ownClubId,
  voting,
  onVote,
}: {
  award: Award;
  data: SeasonAwards;
  clubs: Map<string, Club>;
  ownClubId: string | null;
  voting: boolean;
  onVote: (kind: AwardKind, id: string) => void;
}) {
  const label = AWARD_LABELS[award.kind];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {ICONS[award.kind]} {label}
        </CardTitle>
        <p className="text-sm text-muted">{awardDescription(award.kind, data.rules)}</p>
        {award.totalVotes !== null && (
          <p className="text-xs text-muted">Toplam {award.totalVotes} oy</p>
        )}
      </CardHeader>
      <CardContent>
        {award.candidates.length === 0 ? (
          <p className="text-sm text-muted">Bu ödül için aday yok.</p>
        ) : (
          <ol aria-label={`${label} adayları`} className="flex flex-col gap-2">
            {award.candidates.map((c) => (
              <CandidateRow
                key={c.id}
                c={c}
                award={award}
                status={data.status}
                clubs={clubs}
                ownClubId={ownClubId}
                voting={voting}
                onVote={onVote}
              />
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

/** Şampiyonlar ve kazananların özeti (tören). */
export function Ceremony({ data, clubs }: { data: SeasonAwards; clubs: Map<string, Club> }) {
  const champ = data.championClubId ? clubs.get(data.championClubId) : undefined;
  const cupWinner = data.cupWinnerClubId ? clubs.get(data.cupWinnerClubId) : undefined;
  return (
    <Card className="border-warning/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Trophy className="size-5 text-warning" aria-hidden /> {data.season}. sezon töreni
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl aria-label="Tören özeti" className="grid gap-2 text-sm">
          {champ && (
            <div className="flex min-h-11 items-center gap-2">
              <dt className="w-32 shrink-0 text-muted">Lig şampiyonu</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <ClubBadge club={champ} size="sm" />
                <span className="truncate font-semibold">{champ.name}</span>
              </dd>
            </div>
          )}
          {cupWinner && (
            <div className="flex min-h-11 items-center gap-2">
              <dt className="w-32 shrink-0 text-muted">Kupa şampiyonu</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <ClubBadge club={cupWinner} size="sm" />
                <span className="truncate font-semibold">{cupWinner.name}</span>
              </dd>
            </div>
          )}
          {data.awards.map((a) => {
            const w = a.candidates.find((c) => c.id === a.winnerId);
            if (!w) return null;
            return (
              <div key={a.kind} className="flex min-h-11 items-center gap-2">
                <dt className="w-32 shrink-0 text-muted">{AWARD_LABELS[a.kind]}</dt>
                <dd className="min-w-0 truncate font-semibold">{w.playerName}</dd>
              </div>
            );
          })}
        </dl>
      </CardContent>
    </Card>
  );
}

/** Ödülün kuralları ve gelişim şansı (sonuç gizli). */
export function AwardRulesNote({ data }: { data: SeasonAwards }) {
  const r = data.rules;
  const boosted = BOOSTED_AWARDS.map((k) => AWARD_LABELS[k]).join(", ");
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3 text-xs text-muted">
      <p>
        Oylama son lig maçından sonra {dec(r.votingDays)} gün açık kalır. Her ödülde 1 oyun var,
        kapanana kadar değiştirebilirsin; kendi takımının oyuncusuna oy veremezsin. Oylar kapanınca
        bütün kazananlar birlikte açıklanır.
      </p>
      <p>
        {boosted} kazananının potansiyeli {pct(r.potentialChance)} ihtimalle +
        {dec(r.potentialBoost)}, gelişim katsayısı da ayrıca {pct(r.growthChance)} ihtimalle +
        {dec(r.growthBoost)} artar. Sonuç gizli kalır. Yılın Çöpü yalnızca bir utançtır.
      </p>
      {data.status === "voting" && data.closesAt && (
        <p className="font-semibold text-foreground">
          Oylama {formatKickoff(data.closesAt)} kapanır.
        </p>
      )}
    </div>
  );
}

/** Oyuncu profili: açıklanan ödüllerden kazandıkları. */
export function PlayerAwards({
  data,
  playerId,
}: {
  data: SeasonAwards | undefined;
  playerId: string;
}) {
  if (data?.status !== "revealed") return null;
  const won = data.awards.filter((a) =>
    a.candidates.some((c) => c.id === a.winnerId && c.playerId === playerId),
  );
  if (won.length === 0) return null;
  return (
    <ul aria-label="Sezon ödülleri" className="flex flex-wrap gap-2">
      {won.map((a) => (
        <li key={a.kind}>
          <Link
            to="/awards"
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-sm",
              a.kind === "flop"
                ? "border-danger/40 bg-danger/10 text-danger"
                : "border-warning/40 bg-warning/10 text-warning",
            )}
          >
            {a.kind === "flop" ? (
              <Trash2 className="size-4" aria-hidden />
            ) : (
              <Trophy className="size-4" aria-hidden />
            )}
            {data.season}. sezon {AWARD_LABELS[a.kind]}
          </Link>
        </li>
      ))}
    </ul>
  );
}
