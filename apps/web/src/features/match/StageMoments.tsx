import type { Score } from "@kagz/shared";
import { ArrowDown, ArrowUp, CircleDot, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { GoalMoment, MomentKind, StageMoment } from "./moments";

/**
 * Gol duraklamasında sahanın üstünde gösterilen gol kartı (GAME_DESIGN › Maç izleme kuralları ›
 * Gol anı): "GOL!" yazısı büyüyerek girer, golü yazılan takımın rengi kısa bir an parlar, altında
 * golü atan (forma numarası, adı, dakika), golün nasıl atıldığı, asist ve yeni skor durur.
 * "Hareketi azalt" açıksa her şey hareketsiz belirir (`index.css`).
 */
export function GoalOverlay({
  goal,
  score,
  homeName,
  awayName,
}: {
  goal: GoalMoment;
  score: Score;
  homeName: string;
  awayName: string;
}) {
  const home = goal.side === "home";
  const detail = [goal.how, goal.assist ? `Asist: ${goal.assist}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      role="status"
      data-goal-moment={goal.side}
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-lg bg-background/55"
    >
      <div
        aria-hidden
        className={cn("goal-flash absolute inset-0", home ? "bg-home" : "bg-away")}
      />
      <span
        className={cn(
          "goal-title relative font-display text-6xl leading-none font-bold tracking-wide drop-shadow-lg lg:text-8xl",
          home ? "text-home" : "text-away",
        )}
      >
        GOL!
      </span>
      <div className="goal-card relative mt-2 w-[min(90%,22rem)] rounded-xl lg:mt-3 lg:w-[min(90%,26rem)] border border-border bg-surface px-3 py-2 text-center shadow-lg">
        <div className="flex items-center justify-center gap-2">
          {goal.shirtNumber !== null && (
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-background tabular-nums",
                goal.scorerSide === "home" ? "bg-home" : "bg-away",
              )}
            >
              {goal.shirtNumber}
            </span>
          )}
          <span className="min-w-0 truncate text-base font-bold lg:text-lg">{goal.scorer}</span>
          <span className="shrink-0 text-sm text-muted tabular-nums">{goal.minute}</span>
        </div>
        {detail && <div className="mt-0.5 truncate text-xs text-muted">{detail}</div>}
        <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-t border-border pt-1.5 text-sm font-semibold">
          <span className="truncate text-right text-home">{homeName}</span>
          <span className="font-display text-xl leading-none font-bold tabular-nums">
            <span className={cn("inline-block", home && "goal-score text-home")}>{score.home}</span>
            {" – "}
            <span className={cn("inline-block", !home && "goal-score text-away")}>
              {score.away}
            </span>
          </span>
          <span className="truncate text-left text-away">{awayName}</span>
        </div>
      </div>
    </div>
  );
}

/** Kırmızı kart ve penaltıda sahanın kenarı da kısa bir an parlar. */
const EDGE_COLOR: Partial<Record<MomentKind, string>> = {
  redCard: "var(--color-danger)",
  penalty: "var(--color-foreground)",
};

function MomentIcon({ kind }: { kind: MomentKind }) {
  switch (kind) {
    case "yellowCard":
    case "redCard":
      // Hakemin kaldırdığı kart.
      return (
        <span
          aria-hidden
          className={cn(
            "moment-card block h-6 w-4 rounded-[3px] shadow",
            kind === "yellowCard" ? "bg-warning" : "bg-danger",
          )}
        />
      );
    case "penalty":
      return <CircleDot aria-hidden className="moment-pulse size-6 text-foreground" />;
    case "injury":
      return (
        <span
          aria-hidden
          className="moment-pulse flex size-6 items-center justify-center rounded-md bg-danger text-background"
        >
          <Plus className="size-4" strokeWidth={3.5} />
        </span>
      );
    case "woodwork":
      // Kale direği.
      return (
        <svg aria-hidden viewBox="0 0 24 24" className="moment-shake size-6 text-foreground">
          <path
            d="M4 20V6h16v14"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "substitution":
      return (
        <span aria-hidden className="flex items-center">
          <ArrowUp className="moment-rise size-4 text-success" strokeWidth={3} />
          <ArrowDown className="moment-sink -ml-1 size-4 text-danger" strokeWidth={3} />
        </span>
      );
  }
}

/**
 * Kart, penaltı, sakatlık, direk ve oyuncu değişikliğinde sahanın üstünde kısa süre beliren şerit.
 * Oynatmayı durdurmaz; birkaç saniye sonra kendiliğinden kalkar (`useStageMoment`).
 */
export function MomentBanner({
  moment,
  teamName,
  placement = "top",
}: {
  moment: StageMoment;
  teamName: string;
  /** Dokunulan oyuncunun kartı üstteyse şerit alta iner. */
  placement?: "top" | "bottom";
}) {
  const edge = EDGE_COLOR[moment.kind];
  return (
    <div
      role="status"
      data-moment={moment.kind}
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg"
    >
      {edge && (
        <div
          aria-hidden
          className="moment-edge absolute inset-0 rounded-lg"
          style={{ boxShadow: `inset 0 0 0 3px ${edge}, inset 0 0 28px ${edge}` }}
        />
      )}
      <div
        className={cn(
          "absolute inset-x-0 flex justify-center px-2",
          placement === "top" ? "top-2" : "bottom-2",
        )}
      >
        <div className="moment-banner flex max-w-full items-stretch overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
          <span
            aria-hidden
            className={cn("w-1.5 shrink-0", moment.side === "home" ? "bg-home" : "bg-away")}
          />
          <div className="flex min-w-0 items-center gap-2.5 py-1.5 pr-3 pl-2.5">
            <span className="flex w-7 shrink-0 items-center justify-center">
              <MomentIcon kind={moment.kind} />
            </span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-xs font-bold tracking-wide uppercase">
                {moment.title}
                <span className="font-semibold text-muted normal-case"> · {teamName}</span>
              </div>
              {moment.playerOut !== undefined ? (
                <div className="truncate text-sm font-semibold">
                  <span className="text-success">Giren</span> {moment.player}
                  <span className="text-muted"> · </span>
                  <span className="text-danger">Çıkan</span> {moment.playerOut}
                </div>
              ) : (
                <div className="truncate text-sm font-semibold">{moment.player}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
