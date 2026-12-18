import type { Club, MatchDetail } from "@kagz/shared";
import { Share2 } from "lucide-react";
import { useState, useId } from "react";
import { createPortal } from "react-dom";
import { ShareImageDialog, slugFileName } from "@/components/ShareImageDialog";
import { leagueShield } from "@/components/ClubBadge";
import { CardCrest } from "@/features/player/PlayerShareCard";
import { formatKickoff } from "@/lib/format";
import { lineupNames } from "./report";

const badgeOf = (club?: Club) => (club ? { ...club, crest: club.crest ?? leagueShield } : null);
const imageOf = (club?: Club) => (club?.crest?.kind === "image" ? club.crest.url : null);
export function MatchResultCard({
  match,
  home,
  away,
  homeName,
  awayName,
}: {
  match: MatchDetail;
  home?: Club;
  away?: Club;
  homeName: string;
  awayName: string;
}) {
  const [open, setOpen] = useState(false);
  const uid = useId().replace(/:/g, "");
  const { fixture, ratings, playerOfTheMatchId: star } = match;
  const score = fixture.score;
  if (!score || fixture.status !== "played") return null;
  const player = star && match.lineups ? lineupNames(match.lineups).get(star) : null;
  const rating =
    star && ratings
      ? [...ratings.home, ...ratings.away].find((r) => r.playerId === star)?.rating
      : undefined;
  const competition =
    fixture.competition === "cup"
      ? "Kupa"
      : fixture.competition === "playoff"
        ? "Play-off"
        : fixture.competition === "friendly"
          ? "Dostluk maçı"
          : fixture.competition === "tournament"
            ? "Salı Turnuvası"
            : fixture.round + ". hafta";
  const result = score.home + " – " + score.away;
  const title = homeName + " " + result + " " + awayName;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-auto mt-2 flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-home hover:bg-home/10"
      >
        <Share2 className="size-4" aria-hidden />
        Sonuç görseli
      </button>
      {open &&
        createPortal(
          <ShareImageDialog
            title="Maç sonucu"
            shareTitle={title}
            fileName={slugFileName(title, "mac-sonucu")}
            crestUrl={imageOf(home)}
            awayCrestUrl={imageOf(away)}
            onClose={() => setOpen(false)}
          >
            {(ref, h, a) => (
              <svg
                ref={ref}
                viewBox="0 0 540 540"
                className="w-full max-w-[24rem]"
                role="img"
                aria-label={title}
                fontFamily="Arial, sans-serif"
                fill="#f6f9ff"
                fontWeight="700"
                textAnchor="middle"
              >
                <defs>
                  <linearGradient id={uid + "bg"} x1="0" y1="0" x2="1" y2="1">
                    <stop stopColor="#1a3455" />
                    <stop offset=".6" stopColor="#101d30" />
                    <stop offset="1" stopColor="#14283e" />
                  </linearGradient>
                  <radialGradient id={uid + "home"}>
                    <stop stopColor={home?.primaryColor ?? "#328bff"} stopOpacity=".35" />
                    <stop offset="1" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id={uid + "away"}>
                    <stop stopColor={away?.primaryColor ?? "#ffaf46"} stopOpacity=".35" />
                    <stop offset="1" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <rect width="540" height="540" fill={"url(#" + uid + "bg)"} />
                <circle cx="50" cy="232" r="220" fill={"url(#" + uid + "home)"} />
                <circle cx="490" cy="232" r="220" fill={"url(#" + uid + "away)"} />
                <path d="M32 84H508M32 462H508" stroke="#ffffff" opacity=".17" />
                <text x="32" y="53" textAnchor="start" fontSize="19">
                  KAGZ <tspan fill="#76b6ff">SÜPER LİG</tspan>
                </text>
                <text x="508" y="53" textAnchor="end" fontSize="16" fill="#bbcee7">
                  {competition}
                </text>
                <text x="270" y="136" fontSize="15" fill="#94edc8" letterSpacing="3">
                  {fixture.forfeit ? "HÜKMEN" : "MAÇ SONU"}
                </text>
                <text x="270" y="252" fontSize={result.length > 5 ? 46 : 65}>
                  {result}
                </text>
                {[homeName, awayName].map((name, i) => {
                  const x = i ? 430 : 110;
                  return (
                    <g key={i}>
                      <g transform={"translate(" + (x - 42) + " 188)"}>
                        <CardCrest club={badgeOf(i ? away : home)} crestImage={i ? a : h} />
                      </g>
                      <text x={x} y="310" fontSize={Math.min(19, 270 / name.length)}>
                        {name}
                      </text>
                    </g>
                  );
                })}
                <rect
                  x="32"
                  y="355"
                  width="476"
                  height="80"
                  rx="14"
                  fill="#ffffff"
                  opacity=".065"
                />
                <text x="54" y="385" textAnchor="start" fontSize="14" fill="#9eb8d6">
                  {player ? "MAÇIN OYUNCUSU" : "MAÇ TARİHİ"}
                </text>
                <text
                  x="54"
                  y="415"
                  textAnchor="start"
                  fontSize={Math.min(22, 460 / (player?.length || 1))}
                >
                  {player || formatKickoff(fixture.scheduledAt)}
                </text>
                <text x="484" y="409" fontSize="28" textAnchor="end" fill="#ffcf67">
                  {rating?.toFixed(1).replace(".", ",")}
                </text>
                <text x="270" y="503" fontSize="16" fill="#b6cbe5">
                  {fixture.season}. sezon ·{" "}
                  {player ? formatKickoff(fixture.scheduledAt) : competition}
                </text>
              </svg>
            )}
          </ShareImageDialog>,
          document.body,
        )}
    </>
  );
}
