import {
  POSITIONS,
  POSITION_LABELS,
  type Club,
  type PlayerValue,
  type Position,
} from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { usePlayerValues } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

const SELECT = "min-h-11 min-w-0 rounded-md border border-border bg-surface px-2 text-sm";

/**
 * Oyuncu değer sıralaması (GAME_DESIGN › Son transferler ve oyuncu değer sıralaması): ligdeki
 * bütün oyuncular (A takım ve PAF) değerine göre. Mevki ve kulüp süzgeci sırayı değiştirmez:
 * numara her zaman lig genelindeki sıradır.
 */
export function PlayerValues({
  clubs,
  ownClubId,
}: {
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const [position, setPosition] = useState<Position | "">("");
  const [clubId, setClubId] = useState("");
  const values = usePlayerValues({
    ...(position ? { position } : {}),
    ...(clubId ? { clubId } : {}),
  });
  const list = values.data?.pages.flatMap((p) => p.players) ?? [];
  const total = values.data?.pages.at(-1)?.total ?? 0;
  const clubOptions = [...clubs.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Oyuncu değerleri</CardTitle>
        <p className="text-xs text-muted">
          Ligdeki bütün oyuncular değerine göre. Değer taban fiyattır (MY ve yaştan); sıra numarası
          süzgeçten bağımsız lig sırasıdır.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
            Mevki
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value as Position | "")}
              className={SELECT}
            >
              <option value="">Hepsi</option>
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {POSITION_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
            Kulüp
            <select value={clubId} onChange={(e) => setClubId(e.target.value)} className={SELECT}>
              <option value="">Hepsi</option>
              {clubOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {values.isLoading ? (
          <LoadingList rows={4} />
        ) : values.error && list.length === 0 ? (
          <ErrorBox error={values.error} />
        ) : list.length === 0 ? (
          <p className="text-sm text-muted">Bu süzgece uyan oyuncu yok.</p>
        ) : (
          <>
            <ol className="flex flex-col gap-1" aria-label="Oyuncu değerleri">
              {list.map((p) => (
                <PlayerRow
                  key={p.playerId}
                  row={p}
                  club={clubs.get(p.clubId)}
                  own={p.clubId === ownClubId}
                />
              ))}
            </ol>
            <p className="text-xs text-muted">
              {total} oyuncudan {list.length} tanesi gösteriliyor.
            </p>
            {values.hasNextPage && (
              <Button
                variant="outline"
                className="h-11"
                disabled={values.isFetchingNextPage}
                onClick={() => void values.fetchNextPage()}
              >
                {values.isFetchingNextPage ? "Yükleniyor…" : "Daha fazla oyuncu"}
              </Button>
            )}
            {values.isFetchNextPageError && <ErrorBox error={values.error} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function PlayerRow({ row, club, own }: { row: PlayerValue; club: Club | undefined; own: boolean }) {
  const clubName = club?.name ?? "Kulüp";
  return (
    <li className={cn("rounded-lg border border-border/60", own && "border-home/60 bg-surface-2")}>
      <Link
        to={`/players/${row.playerId}`}
        className="flex min-h-14 items-center gap-2 px-2 py-1"
        aria-label={`${row.rank}. ${row.name}, ${clubName}, değeri ${formatMoney(row.value)}`}
      >
        <span className="w-7 shrink-0 text-right font-display font-bold text-muted tabular-nums">
          {row.rank}
        </span>
        <span className="w-9 shrink-0 rounded bg-surface-2 px-1 text-center text-xs font-medium text-muted">
          {POSITION_LABELS[row.position]}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{row.name}</span>
          {/* Dar ekranda kulübü arma (ya da kısa ad) gösterir; tam ad bağlantının adındadır. */}
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted">
            {club ? (
              <ClubBadge club={club} size="sm" />
            ) : (
              <span className="truncate">{clubName}</span>
            )}
            <span className="shrink-0 tabular-nums">
              {row.age} yaş · MY {row.currentAbility}
              {row.squad === "paf" && " · PAF"}
            </span>
          </span>
        </span>
        <span className="shrink-0 font-display text-base font-bold tabular-nums">
          {formatMoney(row.value)}
        </span>
      </Link>
    </li>
  );
}
