import type { PlanMeasure, PlanReview, PlanRow } from "@kagz/shared";
import { ClipboardCheck, Minus, ThumbsDown, ThumbsUp } from "lucide-react";
import { Link } from "react-router";
import { usePlanReview } from "@/hooks/queries";
import { cn } from "@/lib/utils";

const TONES = {
  plus: { Icon: ThumbsUp, label: "Lehine", className: "text-success" },
  minus: { Icon: ThumbsDown, label: "Aleyhine", className: "text-danger" },
  even: { Icon: Minus, label: "Fark yok", className: "text-muted" },
} as const;

const decimal = (v: number) => v.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

/** Tek sayı: senin değerin, çubukta rakibinkine göre payı, altında kıyas. */
function Measure({ m, sign }: { m: PlanMeasure; sign: "+" | "−" }) {
  const total = m.value + m.opponent;
  const good = sign === "+";
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-baseline gap-1.5 leading-tight">
        <span className={cn("font-semibold tabular-nums", good ? "text-success" : "text-danger")}>
          {sign}
          {m.value}
        </span>
        <span className="text-xs text-muted">{m.label}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div
          className={cn("h-full rounded-full", good ? "bg-success" : "bg-danger")}
          style={{ width: `${total > 0 ? (100 * m.value) / total : 0}%` }}
        />
      </div>
      <span className="text-xs text-muted tabular-nums">
        Rakip {m.opponent}
        {m.recent !== null && ` · ortalaman ${decimal(m.recent)}`}
      </span>
    </div>
  );
}

function Row({ row: r }: { row: PlanRow }) {
  const { Icon, label, className } = TONES[r.tone];
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">
          {r.title} <span className="font-normal text-muted">{r.setting}</span>
        </h4>
        <span className={cn("flex items-center gap-1 text-xs", className)}>
          <Icon className="size-3.5" aria-hidden />
          {label}
        </span>
      </div>
      <p className="text-sm leading-snug">{r.text}</p>
      <div className="flex gap-4">
        <Measure m={r.good} sign="+" />
        <Measure m={r.bad} sign="−" />
      </div>
      {r.phases.length > 0 && (
        <ul aria-label={`${r.title}: değişiklikten önce ve sonra`} className="flex flex-col gap-1">
          {r.phases.map((p) => (
            <li
              key={p.minutes}
              className="flex items-center justify-between rounded bg-surface-2 px-2 py-1 text-xs tabular-nums"
            >
              <span className="text-muted">{p.minutes}</span>
              <span>{p.setting}</span>
              <span>
                <span className="font-semibold text-success">+{p.good}</span>{" "}
                <span className="font-semibold text-danger">−{p.bad}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function PlanReviewCard({ review }: { review: PlanReview }) {
  return (
    <section
      aria-labelledby="plan-review-title"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <div>
        <h3 id="plan-review-title" className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardCheck className="size-4" aria-hidden />
          Planın tuttu mu?
        </h3>
        <p className="mt-1 text-xs text-muted">{review.note}</p>
      </div>
      <ul className="flex flex-col">
        {review.rows.map((r) => (
          <Row key={r.key} row={r} />
        ))}
      </ul>
      {review.hiddenRows > 0 && (
        <Link
          to="/analyst"
          className="flex min-h-11 items-center justify-center rounded-md border border-border text-sm text-home"
        >
          Analist tut, {review.hiddenRows} ayarı daha gör
        </Link>
      )}
    </section>
  );
}

/** Maç raporu için: kendi kulübünün bitmiş maçı. Kayıt yoksa (eski maç) sessizce gizlenir. */
export function PlanReviewSection({ clubId, fixtureId }: { clubId: string; fixtureId: string }) {
  const review = usePlanReview(clubId, fixtureId).data;
  return review && review.rows.length > 0 ? <PlanReviewCard review={review} /> : null;
}
