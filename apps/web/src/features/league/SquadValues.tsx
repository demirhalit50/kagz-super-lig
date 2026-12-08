import { POSITION_LABELS, type Club, type ClubSquadValue } from "@kagz/shared";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSquadValues } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

const tenth = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const dash = (v: number | null) => (v === null ? "—" : tenth.format(v));

/**
 * Oyuncu ve kadro değerleri (GAME_DESIGN › Oyuncu ve kadro değerleri): ligdeki bütün kulüpler
 * kadro değerine göre sıralı; her kulübün A takım / PAF değeri, ilk 11 MY'si, A takım yaş
 * ortalaması ve en değerli oyuncusu. Çubuk, kadro değerini ligin en değerli kadrosuyla kıyaslar.
 */
export function SquadValues({
  clubs,
  ownClubId,
}: {
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const values = useSquadValues();
  if (values.isLoading) return <LoadingList rows={4} />;
  if (values.error) return <ErrorBox error={values.error} />;
  const list = values.data?.clubs ?? [];
  const max = Math.max(1, ...list.map((c) => c.totalValue));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kadro değerleri</CardTitle>
        <p className="text-xs text-muted">
          Oyuncu değeri taban fiyattır (MY ve yaştan). Kadro değeri A takım ve PAF toplamı.
        </p>
      </CardHeader>
      <CardContent>
        {list.length === 0 ? (
          <p className="text-sm text-muted">Henüz kulüp yok.</p>
        ) : (
          <ol className="flex flex-col gap-2" aria-label="Kadro değerleri">
            {list.map((row, i) => (
              <ValueRow
                key={row.clubId}
                rank={i + 1}
                row={row}
                club={clubs.get(row.clubId)}
                share={row.totalValue / max}
                own={row.clubId === ownClubId}
              />
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function ValueRow({
  rank,
  row,
  club,
  share,
  own,
}: {
  rank: number;
  row: ClubSquadValue;
  club: Club | undefined;
  share: number;
  own: boolean;
}) {
  const name = club?.name ?? "Kulüp";
  return (
    <li
      className={cn("rounded-lg border border-border/60 p-2", own && "border-home/60 bg-surface-2")}
    >
      <Link
        to={`/clubs/${row.clubId}`}
        className="flex min-h-11 items-center gap-3"
        aria-label={`${rank}. ${name}, kadro değeri ${formatMoney(row.totalValue)}`}
      >
        <span className="w-5 text-right font-display font-bold text-muted tabular-nums">
          {rank}
        </span>
        {club && <ClubBadge club={club} size="sm" />}
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <span className="font-display text-lg font-bold tabular-nums">
          {formatMoney(row.totalValue)}
        </span>
      </Link>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div
          className={cn("h-full rounded-full", own ? "bg-home" : "bg-muted/60")}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <Fact label="A takım" value={`${formatMoney(row.firstValue)} (${row.firstCount})`} />
        <Fact label="PAF" value={`${formatMoney(row.pafValue)} (${row.pafCount})`} />
        <Fact label="İlk 11 MY" value={dash(row.startingElevenAbility)} />
        <Fact label="Yaş ort." value={dash(row.averageAge)} />
      </dl>
      {row.topPlayer && (
        <Link
          to={`/players/${row.topPlayer.playerId}`}
          className="mt-1 flex min-h-11 items-center gap-2 text-xs"
        >
          <span className="text-muted">En değerli</span>
          <span className="rounded bg-surface-2 px-1 font-medium text-muted">
            {POSITION_LABELS[row.topPlayer.position]}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{row.topPlayer.name}</span>
          <span className="font-semibold tabular-nums">{formatMoney(row.topPlayer.value)}</span>
        </Link>
      )}
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
