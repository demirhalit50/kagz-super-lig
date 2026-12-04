import {
  ApiRequestError,
  COACH_CONTRACT_SEASONS_MAX,
  type CoachCandidate,
  type CoachShortlist as Shortlist,
} from "@kagz/shared";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CoachAttributes, coachAverage, coachSummary } from "@/features/coach/CoachAttributes";
import { useCoachShortlist, useSignCoach } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

export function signErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "already_signed_this_week") return "Bu hafta zaten bir antrenör imzaladın.";
    if (err.code === "insufficient_funds") return "Kullanılabilir bütçen bu anlaşmaya yetmiyor.";
    if (err.code === "wage_cap_exceeded") return "Bu maaş, maaş tavanını aşıyor.";
    if (err.status === 404) return "Bu aday artık listede yok; liste yenilenmiş olabilir.";
    if (err.status === 403) return "Yalnızca kendi kulübün için imza atabilirsin.";
  }
  return "Anlaşma yapılamadı. Biraz sonra tekrar dene.";
}

/**
 * Antrenörle doğrudan anlaşma (GAME_DESIGN › Antrenör › Doğrudan anlaşma ve antrenör scout'u):
 * kulübün scout'unun bu hafta getirdiği adaylar. Liste yalnızca sahibine görünür; haftada en
 * fazla bir antrenör imzalanır, imzalanmayan adaylar listeyle gider.
 */
export function CoachShortlist({ clubId }: { clubId: string }) {
  const list = useCoachShortlist(clubId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [signingId, setSigningId] = useState<string | null>(null);

  if (list.isLoading) return <LoadingList rows={3} />;
  if (list.error || !list.data) return <ErrorBox error={list.error} />;
  const data = list.data;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="coach-shortlist-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="coach-shortlist-title" className="font-display text-lg font-semibold">
          Bu haftanın adayları
        </h2>
        <span className="text-xs text-muted">Yenilenme {formatKickoff(data.refreshesAt)}</span>
      </div>
      <p className="-mt-2 text-sm text-muted">
        Kullanılabilir{" "}
        <span className="font-semibold text-foreground tabular-nums">
          {formatMoney(data.available)}
        </span>{" "}
        · Adaylar ilk 11'inin gücüne göre gelir; daha çok ve daha iyi aday için{" "}
        <Link to="/facilities" className="text-home underline">
          scout ağını
        </Link>{" "}
        büyüt.
      </p>
      {data.signedThisWeek && (
        <p role="status" className="rounded-lg border border-border bg-surface-2 p-3 text-sm">
          Bu hafta antrenör imzaladın. Yeni adaylar {formatKickoff(data.refreshesAt)} gelir.
        </p>
      )}
      {data.candidates.length === 0 ? (
        <p className="text-sm text-muted">Bu hafta listede aday kalmadı.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Antrenör adayları">
          {data.candidates.map((c) => (
            <CandidateCard
              key={c.id}
              candidate={c}
              data={data}
              expanded={openId === c.id}
              onToggle={() => setOpenId(openId === c.id ? null : c.id)}
              signing={signingId === c.id}
              onSign={(on) => setSigningId(on ? c.id : null)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function CandidateCard({
  candidate: c,
  data,
  expanded,
  onToggle,
  signing,
  onSign,
}: {
  candidate: CoachCandidate;
  data: Shortlist;
  expanded: boolean;
  onToggle: () => void;
  signing: boolean;
  onSign: (on: boolean) => void;
}) {
  const name = `${c.coach.firstName} ${c.coach.lastName}`;
  const total = c.signingFee + (data.replaceCost ?? 0);
  const canAfford = total <= data.available;
  const blocked = data.signedThisWeek || !canAfford;

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3">
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{name}</span>
          <span className="block text-xs text-muted">
            {c.coach.age} yaş · {coachSummary(c.coach.attributes)}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-lg font-semibold tabular-nums">
            {coachAverage(c.coach.attributes)}
          </span>
          <span className="text-[11px] text-muted">Ort.</span>
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted">Maaş</dt>
          <dd className="font-medium tabular-nums">{formatMoney(c.salary)}/sezon</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">İmza ücreti</dt>
          <dd className="font-medium tabular-nums">{formatMoney(c.signingFee)}</dd>
        </div>
      </dl>
      <button
        type="button"
        className="flex min-h-11 items-center justify-between text-sm text-muted"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        Özellikler
        <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
      </button>
      {expanded && <CoachAttributes attributes={c.coach.attributes} />}
      {signing ? (
        <SignPanel candidate={c} data={data} onClose={() => onSign(false)} />
      ) : (
        <>
          <Button className="h-11" disabled={blocked} onClick={() => onSign(true)}>
            Anlaş
          </Button>
          {!data.signedThisWeek && !canAfford && (
            <p className="text-xs text-warning">
              Kullanılabilir bütçen yetmiyor ({formatMoney(total)} gerekiyor).
            </p>
          )}
        </>
      )}
    </li>
  );
}

function SignPanel({
  candidate: c,
  data,
  onClose,
}: {
  candidate: CoachCandidate;
  data: Shortlist;
  onClose: () => void;
}) {
  const sign = useSignCoach(data.clubId);
  const [seasons, setSeasons] = useState(1);
  const name = `${c.coach.firstName} ${c.coach.lastName}`;
  const total = c.signingFee + (data.replaceCost ?? 0);

  return (
    <div
      role="alertdialog"
      aria-label={`${name} ile anlaşma`}
      className="flex flex-col gap-3 rounded-lg border border-home/40 bg-home/10 p-3 text-sm"
    >
      <fieldset className="flex flex-col gap-2" disabled={sign.isPending}>
        <legend className="mb-1 font-medium">Sözleşme süresi</legend>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: COACH_CONTRACT_SEASONS_MAX }, (_, i) => i + 1).map((n) => (
            <label
              key={n}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-2",
                seasons === n ? "border-home bg-home/10 font-semibold" : "border-border",
              )}
            >
              <input
                type="radio"
                name={`seasons-${c.id}`}
                className="sr-only"
                checked={seasons === n}
                onChange={() => setSeasons(n)}
              />
              {n} sezon
            </label>
          ))}
        </div>
      </fieldset>
      <ul className="flex flex-col gap-1">
        <li className="flex justify-between gap-2">
          <span>İmza ücreti</span>
          <span className="tabular-nums">{formatMoney(c.signingFee)}</span>
        </li>
        {data.replaceCost !== null && (
          <li className="flex justify-between gap-2">
            <span>Şimdiki antrenörün tazminatı</span>
            <span className="tabular-nums">{formatMoney(data.replaceCost)}</span>
          </li>
        )}
        <li className="flex justify-between gap-2 border-t border-border pt-1 font-semibold">
          <span>Şimdi bütçenden düşer</span>
          <span className="tabular-nums">{formatMoney(total)}</span>
        </li>
      </ul>
      <p className="text-muted">
        Maaşı {formatMoney(c.salary)}/sezon, {seasons} sezon boyunca.
        {data.replaceCost !== null && " Şimdiki antrenörün gönderilir."} Bu hafta başka antrenör
        imzalayamazsın.
      </p>
      {sign.error && (
        <p role="alert" className="text-danger">
          {signErrorMessage(sign.error)}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-11" onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          className="h-11"
          disabled={sign.isPending}
          onClick={() =>
            sign.mutate({ candidateId: c.id, contractSeasons: seasons }, { onSuccess: onClose })
          }
        >
          {sign.isPending ? "İmzalanıyor…" : "İmzala"}
        </Button>
      </div>
    </div>
  );
}
