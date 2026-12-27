import {
  ApiRequestError,
  moraleLabel,
  PRESS_TONE_LABELS,
  type Club,
  type PressConference,
  type PressQuestion,
  type PressTone,
} from "@kagz/shared";
import { ChevronRight, Mic } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { useAnswerPress } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

const num = (n: number) => n.toLocaleString("tr-TR");
const pct = (p: number) => `%${Math.round(p * 100)}`;

export function pressErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "already_answered") return "Bu soruyu zaten cevapladın.";
    if (err.code === "press_closed") return "Cevap süresi doldu; taktik kilitlendi.";
    if (err.code === "stale_fixture") return "Bu maçın basın toplantısı geçti. Sayfayı yenile.";
  }
  return "Cevap kaydedilemedi. Biraz sonra tekrar dene.";
}

/** Moral rozeti: yüksek yeşil, düşük sarı, normal sade. */
export function MoraleBadge({ pc }: { pc: PressConference }) {
  const effect = pc.morale === 0 ? "" : ` (${pc.morale > 0 ? "+" : "−"}${num(pc.rules.effect)})`;
  return (
    <Badge variant={pc.morale > 0 ? "success" : pc.morale < 0 ? "warning" : "outline"}>
      {moraleLabel(pc.morale)}
      {effect}
    </Badge>
  );
}

const deltaText = (d: number) =>
  d > 0 ? "+1 · taraftar coştu" : d < 0 ? "−1 · ters tepti" : "0 · olay çıkmadı";

/** Toplantının ne zaman, kimin maçı için olduğu (kart ve pencere başlığının altında). */
function pressSubtitle(pc: PressConference, clubs: Club[] | undefined): string {
  const opponent = clubs?.find((c) => c.id === pc.opponentClubId);
  return `${opponent?.name ?? "Rakip"} maçı öncesi · ${
    pc.open ? `son cevap ${formatKickoff(pc.deadline)}` : "cevap süresi doldu"
  }`;
}

/** Moral durumu, sorular ve kural açıklaması (kartta ve açılır pencerede aynı). */
function PressConferenceBody({ clubId, pc }: { clubId: string; pc: PressConference }) {
  const answered = pc.questions.filter((q) => q.answer).length;
  const { rules } = pc;
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-wrap items-center gap-2" role="status" aria-label="Moral">
        <MoraleBadge pc={pc} />
        <span className="text-muted tabular-nums">
          Toplam {pc.total > 0 ? "+" : ""}
          {pc.total} · {answered}/{pc.questions.length} cevap
        </span>
      </div>
      <div className="rounded-xl border border-border bg-gradient-to-r from-home/15 to-surface p-3">
        <p className="mb-2 font-semibold">
          {answered === pc.questions.length
            ? "Toplantı özeti"
            : pc.open
              ? "Basın odası"
              : "Toplantı sona erdi"}
        </p>
        <div className="flex gap-1" aria-hidden>
          {pc.questions.map((q) => (
            <div
              key={q.id}
              className={cn("h-1.5 flex-1 rounded-full", q.answer ? "bg-home" : "bg-surface-2")}
            />
          ))}
        </div>
        {answered > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs">Yanıtlarını oku</summary>
            {pc.questions.map(
              (q) =>
                q.answer && (
                  <blockquote className="mt-2 border-l-2 border-home pl-3" key={q.id}>
                    {q.options.find((o) => o.tone === q.answer?.tone)?.text}
                  </blockquote>
                ),
            )}
          </details>
        )}
      </div>
      <ol className="flex flex-col gap-4">
        {pc.questions.map((q, i) => (
          <li key={q.id}>
            <Question clubId={clubId} pc={pc} q={q} index={i} />
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted">
        Sakin 0 puan. Sert {pct(rules.harshSuccessChance)} ihtimalle +1, yoksa −1. Trol{" "}
        {pct(rules.trollSuccessChance)} ihtimalle +1, yoksa −1. Toplam +{rules.threshold} ya da
        üstüyse moral yüksek, −{rules.threshold} ya da altıysa düşük: yalnızca bu maçta tüm
        oyunculara ±{num(rules.effect)}. Cevaplar değiştirilemez; spiker haberleştirir.
      </p>
    </div>
  );
}

/**
 * Basın toplantısı (GAME_DESIGN › Basın toplantısı): sıradaki maç için 3 soru, her birine sakin,
 * sert ya da trol cevap. Cevap değiştirilemez; sonuç hemen görünür. Toplam eşiği geçerse o maç
 * için moral değişir.
 */
export function PressConferenceCard({
  clubId,
  pc,
  clubs,
}: {
  clubId: string;
  pc: PressConference;
  clubs: Club[] | undefined;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mic className="size-5 text-muted" aria-hidden /> Basın toplantısı
        </CardTitle>
        <p className="text-sm text-muted">{pressSubtitle(pc, clubs)}</p>
      </CardHeader>
      <CardContent>
        <PressConferenceBody clubId={clubId} pc={pc} />
      </CardContent>
    </Card>
  );
}

/** Cevap bekleyen soru sayısı; süre dolduysa 0. */
export function pressQuestionsLeft(pc: PressConference): number {
  return pc.open ? pc.questions.filter((q) => !q.answer).length : 0;
}

/** Ana sayfada basın toplantısı penceresini açık getiren adres parametresi (`/?press=1`). */
const PRESS_PARAM = "press";

/**
 * Basın toplantısı penceresinin açık / kapalı durumu. Satır "Yapılacaklar"dan bilgi satırlarına
 * taşınsa da (son soru cevaplanınca) pencere kapanmasın diye durum sayfada tutulur. Taktik
 * ekranındaki özetin bağlantısı (`/?press=1`) pencereyi açık getirir.
 */
export function usePressSheet() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(() => params.get(PRESS_PARAM) === "1");
  const close = () => {
    setOpen(false);
    if (params.has(PRESS_PARAM)) {
      const next = new URLSearchParams(params);
      next.delete(PRESS_PARAM);
      setParams(next, { replace: true });
    }
  };
  return { open, show: () => setOpen(true), close };
}

/**
 * Ana sayfadaki tek satırlık giriş: sorular ve cevaplar dokununca açılan penceredir (ana sayfa
 * iki ekran uzamasın). Satırda moral ve bekleyen soru sayısı görünür.
 */
export function PressConferenceRow({ pc, onOpen }: { pc: PressConference; onOpen: () => void }) {
  const left = pressQuestionsLeft(pc);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-lg border bg-surface p-3 text-left text-sm hover:bg-surface-2",
        left > 0 ? "border-home/50" : "border-border",
      )}
    >
      <Mic className={cn("size-5 shrink-0", left > 0 ? "text-home" : "text-muted")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
          Basın toplantısı
          <MoraleBadge pc={pc} />
        </span>
        <span className="block truncate text-xs text-muted">
          {left > 0
            ? `${left} soru bekliyor · son cevap ${formatKickoff(pc.deadline)}`
            : pc.open
              ? "Bütün soruları cevapladın."
              : "Cevap süresi doldu."}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </button>
  );
}

/** Basın toplantısının soruları ve cevapları, açılır pencerede. */
export function PressConferenceSheet({
  clubId,
  pc,
  clubs,
  onClose,
}: {
  clubId: string;
  pc: PressConference;
  clubs: Club[] | undefined;
  onClose: () => void;
}) {
  return (
    <Sheet title="Basın toplantısı" description={pressSubtitle(pc, clubs)} onClose={onClose}>
      <PressConferenceBody clubId={clubId} pc={pc} />
    </Sheet>
  );
}

function Question({
  clubId,
  pc,
  q,
  index,
}: {
  clubId: string;
  pc: PressConference;
  q: PressQuestion;
  index: number;
}) {
  const answer = useAnswerPress(clubId);
  const [tone, setTone] = useState<PressTone | null>(null);
  const name = `press-${q.id}`;

  if (q.answer) {
    const said = q.options.find((o) => o.tone === q.answer!.tone);
    return (
      <div className="flex flex-col gap-1">
        <p className="font-medium">
          {index + 1}. {q.text}
        </p>
        <p className="rounded-md bg-surface-2 p-2">
          <span className="text-muted">{PRESS_TONE_LABELS[q.answer.tone]}:</span> “{said?.text}”
        </p>
        <p
          className={cn(
            "text-xs tabular-nums",
            q.answer.delta > 0
              ? "text-success"
              : q.answer.delta < 0
                ? "text-warning"
                : "text-muted",
          )}
        >
          {deltaText(q.answer.delta)}
        </p>
      </div>
    );
  }

  return (
    <fieldset className="flex flex-col gap-2" disabled={!pc.open || answer.isPending}>
      <legend className="mb-1 font-medium">
        {index + 1}. {q.text}
      </legend>
      {q.options.map((o) => (
        <label
          key={o.tone}
          className={cn(
            "flex min-h-11 cursor-pointer items-start gap-2 rounded-md border px-3 py-2",
            tone === o.tone ? "border-home bg-home/10" : "border-border",
            !pc.open && "cursor-not-allowed opacity-60",
          )}
        >
          <input
            type="radio"
            name={name}
            className="mt-1"
            checked={tone === o.tone}
            onChange={() => setTone(o.tone)}
          />
          <span>
            <span className="font-semibold">{PRESS_TONE_LABELS[o.tone]}</span>
            <span className="block text-muted">“{o.text}”</span>
          </span>
        </label>
      ))}
      {pc.open && tone && (
        <div role="status" className="rounded-lg border border-border bg-surface-2 p-3 text-xs">
          <strong>{PRESS_TONE_LABELS[tone]} yanıt</strong> ·{" "}
          {tone === "calm" ? (
            "Toplam puanın değişmez."
          ) : (
            <>
              +1 ihtimali{" "}
              {pct(tone === "harsh" ? pc.rules.harshSuccessChance : pc.rules.trollSuccessChance)}.
              Yeni toplamın {pc.total + 1} veya {pc.total - 1} olur.
            </>
          )}{" "}
          Gönderdikten sonra değiştiremezsin.
        </div>
      )}
      {pc.open ? (
        <Button
          className="h-11"
          disabled={!tone || answer.isPending}
          onClick={() => tone && answer.mutate({ fixtureId: pc.fixtureId, questionId: q.id, tone })}
        >
          Cevabı ver
        </Button>
      ) : (
        <p className="text-xs text-muted">Cevaplanmadı (0 puan).</p>
      )}
      {answer.error && (
        <p role="alert" className="text-xs text-danger">
          {pressErrorMessage(answer.error)}
        </p>
      )}
    </fieldset>
  );
}

/** Taktik ekranı için tek satırlık özet: moral ve ana sayfadaki toplantı penceresine bağlantı. */
export function PressSummary({ pc }: { pc: PressConference }) {
  const left = pc.questions.filter((q) => !q.answer).length;
  return (
    <Link
      to={`/?${PRESS_PARAM}=1`}
      className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm"
    >
      <Mic className="size-4 text-muted" aria-hidden />
      <span className="flex-1">Basın toplantısı</span>
      <MoraleBadge pc={pc} />
      {pc.open && left > 0 && <span className="text-xs text-home">{left} soru bekliyor</span>}
    </Link>
  );
}
