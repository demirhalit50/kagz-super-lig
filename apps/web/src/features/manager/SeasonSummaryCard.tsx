import {
  DIVISION_LABELS,
  SEASON_GOAL_LABELS,
  type Club,
  type SeasonGoalStatus,
  type SeasonSummaryCard,
} from "@kagz/shared";
import { Share2 } from "lucide-react";
import { forwardRef, useId, useState } from "react";
import { ShareImageDialog, slugFileName } from "@/components/ShareImageDialog";
import { Button } from "@/components/ui/button";
import { CardCrest, type CardClub } from "@/features/player/PlayerShareCard";
import { formatMoney } from "@/lib/format";

const W = 360;
const H = 640;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const ACCENT = "#ffd166";
const INK = "#ffffff";
const SOFT = "rgba(255,255,255,0.72)";

const GOAL_STATUS: Record<SeasonGoalStatus, string> = {
  active: "Sürüyor",
  achieved: "Başarıldı",
  failed: "Olmadı",
  void: "Düştü",
};

const rating = (x: number) => x.toLocaleString("tr-TR", { minimumFractionDigits: 1 });
const signed = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${Math.abs(x)}` : "0");
/** SVG'de taşma kesilmez: uzun yazı elle kısaltılır. */
const fit = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Kartın satırları (etiket, değer); boş olanlar yazılmaz. */
export function summaryRows(card: SeasonSummaryCard): [string, string][] {
  const rows: [string, string | null][] = [
    ["Gol kralı", card.topScorer && `${card.topScorer.playerName} · ${card.topScorer.goals} gol`],
    [
      "En yüksek puan",
      card.topRated && `${card.topRated.playerName} · ${rating(card.topRated.averageRating)}`,
    ],
    [
      "En iyi alım",
      card.bestBuy &&
        `${card.bestBuy.playerName} · ${formatMoney(card.bestBuy.fee)} · ${rating(card.bestBuy.averageRating)}`,
    ],
    [
      "En kötü alım",
      card.worstBuy &&
        `${card.worstBuy.playerName} · ${formatMoney(card.worstBuy.fee)} · ${rating(card.worstBuy.averageRating)}`,
    ],
    [
      "En çok puan kaybettiren",
      card.nemesis && `${card.nemesis.name} · ${card.nemesis.pointsLost} puan`,
    ],
    [
      "En farklı galibiyet",
      card.biggestWin &&
        `${card.biggestWin.goalsFor}–${card.biggestWin.goalsAgainst} ${card.biggestWin.opponentClubName}`,
    ],
    [
      "Sezon hedefi",
      card.seasonGoal &&
        `${SEASON_GOAL_LABELS[card.seasonGoal.kind]} · ${GOAL_STATUS[card.seasonGoal.status]}${
          card.seasonGoal.reward ? ` (+${card.seasonGoal.reward} jeton)` : ""
        }`,
    ],
    ["İddia", `${signed(card.bettingNet)} jeton`],
  ];
  return rows.filter((r): r is [string, string] => r[1] !== null);
}

/** Lig sırası yazısı: "3. sıra · Süper Lig" (sıra yoksa yalnızca lig sayıları). */
const placeLine = (card: SeasonSummaryCard) =>
  card.position === null
    ? "Sezon sonunda kulüpte değildi"
    : `${card.position}. sıra${card.division ? ` · ${DIVISION_LABELS[card.division]}` : ""}`;

/**
 * Paylaşılabilir sezon özeti kartı (GAME_DESIGN › Sezon özeti kartı; PNG'ye çevrilir). Oyuncu kartı
 * gibi bütün stiller öznitelik olarak yazılıdır.
 */
export const SeasonCardSvg = forwardRef<
  SVGSVGElement,
  {
    card: SeasonSummaryCard;
    managerName: string;
    club: CardClub | null;
    crestImage?: string | null;
    className?: string;
  }
>(function SeasonCardSvg({ card, managerName, club, crestImage, className }, ref) {
  const gradId = useId().replace(/:/g, "");
  const primary = club?.primaryColor ?? "#2d3a4a";
  const secondary = club?.secondaryColor ?? "#ffffff";
  const rows = summaryRows(card);
  const { wins, draws, losses, goalsFor, goalsAgainst } = card.league;
  const top = 300;
  const step = (H - 60 - top) / Math.max(rows.length, 1);

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      role="img"
      aria-label={`${managerName}, ${card.season}. sezon özeti: ${card.clubName}, ${placeLine(card)}, ${wins} galibiyet ${draws} beraberlik ${losses} mağlubiyet`}
      fontFamily={FONT}
    >
      <defs>
        <linearGradient id={`bg${gradId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={primary} />
          <stop offset="0.45" stopColor="#141b24" />
          <stop offset="1" stopColor="#0b1016" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width={W - 8} height={H - 8} rx="28" fill={`url(#bg${gradId})`} />
      <rect
        x="4"
        y="4"
        width={W - 8}
        height={H - 8}
        rx="28"
        fill="none"
        stroke={secondary}
        strokeWidth="6"
      />

      <text x="32" y="58" fontSize="14" fontWeight="700" fill={ACCENT} letterSpacing="3">
        {card.season}. SEZON ÖZETİ
      </text>
      <text x="32" y="92" fontSize="24" fontWeight="800" fill={INK}>
        {fit(card.clubName, 18)}
      </text>
      <text x="32" y="116" fontSize="14" fill={SOFT}>
        {fit(managerName, 26)}
      </text>
      <g transform={`translate(${W - 32 - 72} 34) scale(${72 / 84})`}>
        <CardCrest club={club} crestImage={crestImage} />
      </g>

      {/* Sıra ve lig sayıları */}
      <text x={W / 2} y="176" textAnchor="middle" fontSize="22" fontWeight="800" fill={INK}>
        {placeLine(card)}
      </text>
      {(
        [
          ["G", wins],
          ["B", draws],
          ["M", losses],
          ["Averaj", `${goalsFor}–${goalsAgainst}`],
        ] as const
      ).map(([label, value], i) => {
        const x = 32 + i * ((W - 64) / 4) + (W - 64) / 8;
        return (
          <g key={label}>
            <text x={x} y="232" textAnchor="middle" fontSize="28" fontWeight="800" fill={INK}>
              {value}
            </text>
            <text x={x} y="254" textAnchor="middle" fontSize="12" fill={SOFT}>
              {label}
            </text>
          </g>
        );
      })}
      <line x1="32" x2={W - 32} y1="276" y2="276" stroke="rgba(255,255,255,0.18)" />

      {rows.map(([label, value], i) => (
        <g key={label}>
          <text x="32" y={top + i * step + 14} fontSize="12" fill={SOFT}>
            {label}
          </text>
          <text x="32" y={top + i * step + 33} fontSize="16" fontWeight="700" fill={INK}>
            {fit(value, 34)}
          </text>
        </g>
      ))}

      <text
        x={W / 2}
        y={H - 22}
        textAnchor="middle"
        fontSize="12"
        fontWeight="700"
        fill={SOFT}
        letterSpacing="3"
      >
        KAGZ SÜPER LİG
      </text>
    </svg>
  );
});

/** Menajer sayfasındaki sezon satırının "Kart" düğmesi ve önizleme penceresi. */
export function SeasonCardButton({
  card,
  managerName,
  club,
}: {
  card: SeasonSummaryCard;
  managerName: string;
  club: Club | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`${card.season}. sezon kartı`}
      >
        <Share2 className="size-4" aria-hidden /> Kart
      </Button>
      {open && (
        <ShareImageDialog
          title={`${card.season}. sezon özeti`}
          fileName={slugFileName(`${managerName}-${card.season}-sezon`, "sezon")}
          shareTitle={`${managerName} · ${card.season}. sezon`}
          crestUrl={club?.crest?.kind === "image" ? club.crest.url : null}
          onClose={() => setOpen(false)}
        >
          {(ref, crestImage) => (
            <SeasonCardSvg
              ref={ref}
              card={card}
              managerName={managerName}
              club={club}
              crestImage={crestImage}
              className="block h-auto w-full max-w-[18rem]"
            />
          )}
        </ShareImageDialog>
      )}
    </>
  );
}
