import {
  POSITION_LABELS,
  YOUTH_SQUAD_MAX,
  type YouthProspect,
  type YouthSquad,
} from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fieldClass } from "@/features/admin/ActionSheet";
import { useAcceptYouthProspect, useYouthProspects } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { abilityTone } from "@/lib/rating";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

/** Yer açmak için ayrılacakların sırası: önce dolgular, sonra güncel MY'si en düşük olan. */
const leavingOrder = (squad: YouthSquad) =>
  [...squad.players].sort(
    (a, b) =>
      Number(b.isFiller) - Number(a.isFiller) || a.player.currentAbility - b.player.currentAbility,
  );

/**
 * Avcının genç önerileri (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş): her hafta yenilenir,
 * menajer istediği kadarını alır. Kadro doluysa yerine kimin gideceği seçilir.
 */
export function YouthProspects({ squad }: { squad: YouthSquad }) {
  const list = useYouthProspects(squad.clubId);
  const accept = useAcceptYouthProspect();
  const [openId, setOpenId] = useState<string | null>(null);
  const data = list.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Avcının önerileri</CardTitle>
        {data?.hasScout && (
          <p className="text-sm text-muted">
            Her hafta yeni gençler gelir; istediğin kadarını al. Almadıkların liste yenilenince
            düşer: {formatKickoff(data.refreshesAt)}.
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {accept.error && (
          <p role="alert" className="text-danger">
            {accept.error.message}
          </p>
        )}
        {list.isLoading ? (
          <LoadingList rows={2} kind="player" />
        ) : list.error || !data ? (
          <ErrorBox error={list.error} />
        ) : (
          <>
            {!data.hasScout && (
              <p className="text-muted">
                Avcın yok: eksik kadron her hafta dolgu gençlerle dolar ama öneri gelmez.{" "}
                <Link
                  to="/scout"
                  className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-2"
                >
                  Avcı tut
                </Link>
              </p>
            )}
            {data.hasScout && data.prospects.length === 0 && (
              <p className="text-muted">Şu an bekleyen öneri yok.</p>
            )}
            {data.prospects.length > 0 && (
              <ul className="flex flex-col" aria-label="Avcının önerileri">
                {data.prospects.map((prospect) => (
                  <ProspectRow
                    key={prospect.player.id}
                    prospect={prospect}
                    squad={squad}
                    open={openId === prospect.player.id}
                    pending={accept.isPending}
                    onOpen={(open) => {
                      accept.reset();
                      setOpenId(open ? prospect.player.id : null);
                    }}
                    onAccept={(releasePlayerId) =>
                      accept.mutate(
                        {
                          clubId: squad.clubId,
                          prospectId: prospect.player.id,
                          releasePlayerId,
                        },
                        { onSuccess: () => setOpenId(null) },
                      )
                    }
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ProspectRow({
  prospect,
  squad,
  open,
  pending,
  onOpen,
  onAccept,
}: {
  prospect: YouthProspect;
  squad: YouthSquad;
  open: boolean;
  pending: boolean;
  onOpen: (open: boolean) => void;
  onAccept: (releasePlayerId: string | null) => void;
}) {
  const p = prospect.player;
  const name = `${p.firstName} ${p.lastName}`;
  const full = squad.players.length >= YOUTH_SQUAD_MAX;
  const candidates = leavingOrder(squad);
  const [picked, setPicked] = useState<string | null>(null);
  // Seçilen oyuncu bu arada kadrodan çıktıysa öneriye dönülür.
  const leaving = candidates.find((y) => y.player.id === picked) ?? candidates[0];

  return (
    <li className="flex flex-col gap-2 border-b border-border/50 py-2 last:border-0">
      <div className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{name}</span>
          <span className="text-xs text-muted tabular-nums">
            {POSITION_LABELS[p.position]} · {p.age} yaş · MY{" "}
            <span className={cn("font-semibold", abilityTone(p.currentAbility))}>
              {p.currentAbility}
            </span>{" "}
            · PO {p.potentialRange.min}–{p.potentialRange.max}
          </span>
          {prospect.fromSeasonIntake && (
            <span className="mt-1">
              <Badge className="bg-success/15 text-success">Sezonluk genç</Badge>
            </span>
          )}
        </span>
        <Button
          className="h-11 shrink-0"
          variant={open ? "outline" : "default"}
          aria-label={open ? `${name}: vazgeç` : `${name}: al`}
          disabled={pending}
          onClick={() => (full ? onOpen(!open) : onAccept(null))}
        >
          {open ? "Vazgeç" : "Al"}
        </Button>
      </div>
      {open && full && leaving && (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <label className="flex flex-col gap-1">
            <span>Kadron dolu. Yerine kim gitsin?</span>
            <select
              className={cn(fieldClass, "h-11")}
              value={leaving.player.id}
              onChange={(e) => setPicked(e.target.value)}
            >
              {candidates.map((y) => (
                <option key={y.player.id} value={y.player.id}>
                  {y.player.firstName} {y.player.lastName} · MY {y.player.currentAbility} · PO{" "}
                  {y.player.potentialRange.min}–{y.player.potentialRange.max}
                  {y.isFiller ? " · Dolgu" : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">
            {leaving.isFiller || leaving.isWeekly
              ? "Seçtiğin genç ligden ayrılır."
              : "Seçtiğin oyuncu serbest kalır; sözleşmesi varsa kalanının yarısı tazminat ödenir."}{" "}
            Geri alınamaz.
          </p>
          <Button
            className="h-auto min-h-11 whitespace-normal py-2"
            disabled={pending}
            onClick={() => onAccept(leaving.player.id)}
          >
            {pending ? "Alınıyor…" : `${name} gelsin, ${leaving.player.lastName} gitsin`}
          </Button>
        </div>
      )}
    </li>
  );
}
