import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  MATCH_FIXING_MAX_FINE,
  MATCH_FIXING_MAX_POINTS,
  MATCH_FIXING_MESSAGE_MAX,
  type MatchFixingDetail,
  type MatchFixingLineupEntry,
  type MatchFixingSuspectDetail,
} from "@kagz/shared";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { adminErrorMessage } from "@/features/admin/admin-errors";
import { SignalList, SuspectBadge } from "@/features/admin/MatchFixingAdmin";
import { AdminTotpGate } from "@/features/admin/TotpGate";
import { useMatchFixingDecision, useMatchFixingDetail, useMe } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";

/**
 * Şüpheli maç (admin; GAME_DESIGN › Admin paneli ve güven › Şike tespiti). Kırmızı bülten buraya
 * bağlanır. Detaylı tarama (puan dökümü, sahadaki ve en iyi 11, taktikler, iddialar, takaslar) ve
 * karar: ceza ya da temize çıkarma. Kendi kulübünün maçında karar verilemez.
 */
export function MatchFixingPage() {
  const me = useMe();
  if (me.data?.user?.role !== "admin") {
    return (
      <>
        <PageTitle>Şüpheli maç</PageTitle>
        <Placeholder phase="Yetki yok">Bu sayfa yalnızca lig yöneticileri içindir.</Placeholder>
      </>
    );
  }
  return (
    <AdminTotpGate>
      <MatchFixingCase />
    </AdminTotpGate>
  );
}

function MatchFixingCase() {
  const { fixtureId } = useParams();
  const detail = useMatchFixingDetail(fixtureId);
  const item = detail.data;
  return (
    <div className="flex flex-col gap-4">
      <Link
        to="/admin?tab=fixing"
        className="flex min-h-11 items-center gap-1 self-start text-sm text-muted"
      >
        <ArrowLeft className="size-4" aria-hidden /> Şüpheli maçlar
      </Link>
      <PageTitle>Şüpheli maç</PageTitle>
      {detail.isPending && <LoadingList rows={3} />}
      {detail.error && <ErrorBox error={detail.error} />}
      {item && (
        <>
          <p className="text-sm">
            <Link to={`/matches/${item.fixtureId}`} className="font-medium text-home underline">
              {item.homeName} {item.score.home}-{item.score.away} {item.awayName}
            </Link>{" "}
            <span className="text-muted">
              · {item.round}. hafta · {formatKickoff(item.playedAt)}
            </span>
          </p>
          {item.ownClub && (
            <p className="rounded-md bg-warning/10 p-2 text-sm">
              Bu senin kulübünün maçı: ceza veremez ve iddiayı karara bağlayamazsın. Başka bir admin
              karar verir.
            </p>
          )}
          {item.suspects.map((s) => (
            <SuspectCard key={s.clubId} detail={item} suspect={s} />
          ))}
          <BetsCard detail={item} />
          {item.trades.length > 0 && <TradesCard detail={item} />}
          {item.penalties.length > 0 && <PenaltiesCard detail={item} />}
        </>
      )}
    </div>
  );
}

function SuspectCard({
  detail,
  suspect,
}: {
  detail: MatchFixingDetail;
  suspect: MatchFixingSuspectDetail;
}) {
  const [sheet, setSheet] = useState<"penalty" | "clear" | null>(null);
  const t = suspect.tactic;
  const open = suspect.status === "open";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {suspect.clubName} <SuspectBadge suspect={suspect} />
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <SignalList suspect={suspect} />
        <p>
          <span className="text-muted">Bu maçtaki taktik:</span> {t.formation}, oyun anlayışı{" "}
          {t.mentality}, pres {t.pressing}
          {t.liveChanges > 0 &&
            ` (maç içinde ${t.liveChanges} değişiklik, en düşük ${t.minMentality} / ${t.minPressing})`}
        </p>
        {suspect.recentTactics.length > 0 && (
          <div>
            <p className="text-muted">Son maçları:</p>
            <ul className="text-xs">
              {suspect.recentTactics.map((r) => (
                <li key={r.fixtureId}>
                  {r.round}. hafta, {r.opponentName}: {r.formation}, anlayış {r.mentality}, pres{" "}
                  {r.pressing}
                </li>
              ))}
            </ul>
          </div>
        )}
        <LineupCompare played={suspect.played} best={suspect.best} />
        {!detail.ownClub && (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={!open} onClick={() => setSheet("clear")}>
              Temiz
            </Button>
            <Button onClick={() => setSheet("penalty")}>Ceza ver</Button>
          </div>
        )}
      </CardContent>
      {sheet === "penalty" && (
        <PenaltySheet detail={detail} suspect={suspect} onClose={() => setSheet(null)} />
      )}
      {sheet === "clear" && (
        <ClearSheet detail={detail} suspect={suspect} onClose={() => setSheet(null)} />
      )}
    </Card>
  );
}

/** Sahadaki 11 ile en iyi 11, yuva yuva. Yuvasında oynamayan ve zayıf olan işaretlenir. */
function LineupCompare({
  played,
  best,
}: {
  played: MatchFixingLineupEntry[];
  best: MatchFixingLineupEntry[];
}) {
  if (played.length === 0) return null;
  const avg = (xs: MatchFixingLineupEntry[]) =>
    xs.length ? (xs.reduce((a, x) => a + x.ability, 0) / xs.length).toFixed(1) : "–";
  return (
    <details className="rounded-md border border-border p-2">
      <summary className="min-h-11 cursor-pointer content-center">
        Sahadaki 11 (ort. {avg(played)}) ve en iyi 11 (ort. {avg(best)})
      </summary>
      <ul className="mt-2 flex flex-col gap-1 text-xs">
        {played.map((p, i) => {
          const b = best[i];
          const off = p.position !== p.slotPosition;
          return (
            <li key={p.playerId} className="grid grid-cols-[2.5rem_1fr_1fr] gap-2">
              <span className="text-muted">{p.slotPosition}</span>
              <span className={cn(off && "text-danger")}>
                {p.name} ({p.position}) {p.ability.toFixed(0)}
              </span>
              <span className="text-muted">{b ? `${b.name} ${b.ability.toFixed(0)}` : "–"}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function BetsCard({ detail }: { detail: MatchFixingDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          İddialar {detail.betsCancelled && <Badge variant="danger">İptal edildi</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {detail.bets.length === 0 ? (
          <p className="text-muted">Bu maça iddia oynanmamış.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {detail.bets.map((b, i) => (
              <li key={i} className={cn("rounded-md border p-2", b.against && "border-danger/60")}>
                <p className="font-medium">
                  {b.userName}
                  {b.clubName && <span className="text-muted"> ({b.clubName})</span>}
                </p>
                <p>
                  {b.pick}
                  {b.selections > 1 && ` · ${b.selections} maçlık kupon`}
                </p>
                <p className="text-xs text-muted">
                  {b.stake} jeton · {b.status}
                  {b.payout !== null && ` · ödeme ${b.payout}`}
                  {b.against && " · şüpheli kulübün kaybına"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TradesCard({ detail }: { detail: MatchFixingDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>İki kulüp arasındaki takaslar</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <ul className="flex flex-col gap-1">
          {detail.trades.map((t) => (
            <li key={t.at}>
              {formatKickoff(t.at)} · {t.kind === "loan" ? "Kiralama" : "Takas"}: {t.proposerName} (
              {formatMoney(t.proposerValue)}) ↔ {t.receiverName} ({formatMoney(t.receiverValue)})
              {t.money !== 0 && `, para ${formatMoney(t.money)}`}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function PenaltiesCard({ detail }: { detail: MatchFixingDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Verilen cezalar</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <ul className="flex flex-col gap-2">
          {detail.penalties.map((p) => (
            <li key={p.id}>
              <p className="font-medium">
                {p.clubName} · {formatKickoff(p.createdAt)}
              </p>
              <p>
                {[
                  p.points > 0 && `${p.points} puan silindi`,
                  p.fine > 0 && `${formatMoney(p.fine)} para cezası`,
                  p.cancelBets && "kuponlar iptal",
                  p.morale && "moral cezası",
                  p.announced && "duyuruldu",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              <p className="text-xs text-muted">Gerekçe: {p.reason}</p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Gerekçe (zorunlu)
      <textarea
        className={cn(fieldClass, "min-h-20")}
        value={value}
        maxLength={ADMIN_REASON_MAX}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="text-xs text-muted">
        En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
      </span>
    </label>
  );
}

function Check({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("flex min-h-11 items-center gap-3 text-sm", disabled && "opacity-60")}>
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

function PenaltySheet({
  detail,
  suspect,
  onClose,
}: {
  detail: MatchFixingDetail;
  suspect: MatchFixingSuspectDetail;
  onClose: () => void;
}) {
  const { penalize } = useMatchFixingDecision(detail.fixtureId);
  const [reason, setReason] = useState("");
  const [points, setPoints] = useState("0");
  const [fine, setFine] = useState("0");
  const [cancelBets, setCancelBets] = useState(false);
  const [morale, setMorale] = useState(false);
  const [announce, setAnnounce] = useState(true);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const p = Number(points);
  const f = Number(fine);
  const valid =
    reason.trim().length >= ADMIN_REASON_MIN &&
    Number.isInteger(p) &&
    p >= 0 &&
    p <= MATCH_FIXING_MAX_POINTS &&
    Number.isInteger(f) &&
    f >= 0 &&
    f <= MATCH_FIXING_MAX_FINE &&
    (p > 0 || f > 0 || cancelBets || morale || announce);

  if (done) {
    return (
      <ActionSheet title="Ceza verildi" submitLabel="Tamam" onSubmit={onClose} onClose={onClose}>
        <p className="text-sm">{done}</p>
      </ActionSheet>
    );
  }

  return (
    <ActionSheet
      title={`Ceza: ${suspect.clubName}`}
      submitLabel="Cezayı ver"
      submitting={penalize.isPending}
      canSubmit={valid}
      error={adminErrorMessage(penalize.error)}
      onClose={onClose}
      onSubmit={() =>
        penalize.mutate(
          {
            clubId: suspect.clubId,
            reason: reason.trim(),
            points: p,
            fine: f,
            cancelBets,
            morale,
            announce,
            ...(message.trim() ? { message: message.trim() } : {}),
          },
          {
            onSuccess: (r) =>
              setDone(
                r.bets
                  ? `${r.bets.coupons} kupon ve ${r.bets.liveBets} canlı bahis iptal edildi; ` +
                      `${r.bets.reclaimed} jeton geri alındı` +
                      (r.bets.negativeWallets > 0
                        ? `, ${r.bets.negativeWallets} kişinin cüzdanı eksiye düştü.`
                        : ".")
                  : "Ceza işlendi.",
              ),
          },
        )
      }
    >
      <label className="flex flex-col gap-1 text-sm">
        Silinecek puan (0–{MATCH_FIXING_MAX_POINTS})
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={MATCH_FIXING_MAX_POINTS}
          className={fieldClass}
          value={points}
          onChange={(e) => setPoints(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Para cezası, € (en çok {formatMoney(MATCH_FIXING_MAX_FINE)})
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={MATCH_FIXING_MAX_FINE}
          step={100_000}
          className={fieldClass}
          value={fine}
          onChange={(e) => setFine(e.target.value)}
        />
      </label>
      <Check checked={cancelBets} onChange={setCancelBets} disabled={detail.betsCancelled}>
        Maçın bütün kuponlarını iptal et
        {detail.betsCancelled
          ? " (zaten iptal)"
          : " (kazanılan jeton geri alınır, eksiye düşebilir)"}
      </Check>
      <Check checked={morale} onChange={setMorale}>
        Moral cezası (sonraki lig maçlarında takım zayıf oynar)
      </Check>
      <Check checked={announce} onChange={setAnnounce}>
        Haber akışında herkese duyur
      </Check>
      {announce && (
        <label className="flex flex-col gap-1 text-sm">
          Duyuruya eklenecek not (isteğe bağlı)
          <textarea
            className={cn(fieldClass, "min-h-16")}
            value={message}
            maxLength={MATCH_FIXING_MESSAGE_MAX}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
      )}
      <ReasonField value={reason} onChange={setReason} />
    </ActionSheet>
  );
}

function ClearSheet({
  detail,
  suspect,
  onClose,
}: {
  detail: MatchFixingDetail;
  suspect: MatchFixingSuspectDetail;
  onClose: () => void;
}) {
  const { clear } = useMatchFixingDecision(detail.fixtureId);
  const [reason, setReason] = useState("");
  return (
    <ActionSheet
      title={`Temiz: ${suspect.clubName}`}
      submitLabel="Temiz say"
      submitting={clear.isPending}
      canSubmit={reason.trim().length >= ADMIN_REASON_MIN}
      error={adminErrorMessage(clear.error)}
      onClose={onClose}
      onSubmit={() =>
        clear.mutate({ clubId: suspect.clubId, reason: reason.trim() }, { onSuccess: onClose })
      }
    >
      <p className="text-sm">
        Bu maçta şike görmediğini kayda geçirirsin. Kulübe bir şey olmaz; vaka listede temiz
        görünür.
      </p>
      <ReasonField value={reason} onChange={setReason} />
    </ActionSheet>
  );
}
