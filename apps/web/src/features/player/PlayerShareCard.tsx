import { POSITION_LABELS, type Club, type PlayerPublic } from "@kagz/shared";
import { Share2 } from "lucide-react";
import { forwardRef, useId, useState } from "react";
import { CREST_SHAPES, SymbolMark } from "@/components/Crest";
import { Button } from "@/components/ui/button";
import { fullName } from "@/features/squad/player-utils";
import { ShareImageDialog } from "@/components/ShareImageDialog";
import { attributeProfile } from "./attribute-profile";
import { displayAttribute } from "@/lib/attribute-scale";

export type CardClub = Pick<
  Club,
  "name" | "shortName" | "primaryColor" | "secondaryColor" | "crest"
>;

const W = 360;
const H = 580;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
/** Kartın vurgu rengi (altıgen): forma renginden bağımsız, koyu zeminde hep okunur. */
const ACCENT = "#ffd166";
const INK = "#ffffff";
const SOFT = "rgba(255,255,255,0.72)";

const RADAR = { cx: W / 2, cy: 420, r: 72 };
const angle = (i: number, n: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
const at = (i: number, n: number, r: number) =>
  [RADAR.cx + r * Math.cos(angle(i, n)), RADAR.cy + r * Math.sin(angle(i, n))] as const;
const poly = (values: number[], scale: (v: number) => number) =>
  values
    .map((v, i) => at(i, values.length, scale(v)))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

/** Uzun soyadı kartın genişliğine sığdırır. */
const nameSize = (s: string) => (s.length > 14 ? 24 : s.length > 10 ? 28 : 32);

/**
 * Paylaşılabilir oyuncu kartı (PNG'ye çevrilir). Bütün stiller öznitelik olarak yazılı: SVG resim
 * olarak çizilirken sayfanın CSS'i ve yazı tipleri kullanılamaz. Arma görseli önceden `data:`
 * adresine çevrilip `crestImage` olarak verilir.
 */
export const PlayerCardSvg = forwardRef<
  SVGSVGElement,
  {
    player: Pick<
      PlayerPublic,
      "firstName" | "lastName" | "position" | "attributes" | "currentAbility" | "age"
    > & { shirtNumber?: number | null };
    club: CardClub | null;
    crestImage?: string | null;
    className?: string;
  }
>(function PlayerCardSvg({ player, club, crestImage, className }, ref) {
  const gradId = useId().replace(/:/g, "");
  const profile = attributeProfile(player);
  const n = profile.length;
  const primary = club?.primaryColor ?? "#2d3a4a";
  const secondary = club?.secondaryColor ?? "#ffffff";
  const scale = (v: number) => (Math.max(0, Math.min(20, v)) / 20) * RADAR.r;

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      role="img"
      aria-label={`${fullName(player)} oyuncu kartı: MY ${player.currentAbility}, ${POSITION_LABELS[player.position]}${club ? `, ${club.name}` : ""}`}
      fontFamily={FONT}
    >
      <defs>
        <linearGradient id={`bg${gradId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={primary} />
          <stop offset="0.55" stopColor="#141b24" />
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
      <rect
        x="14"
        y="14"
        width={W - 28}
        height={H - 28}
        rx="20"
        fill="none"
        stroke="rgba(255,255,255,0.18)"
      />

      {/* MY ve mevki */}
      <text x="36" y="92" fontSize="68" fontWeight="800" fill={INK}>
        {player.currentAbility}
      </text>
      <text x="40" y="124" fontSize="22" fontWeight="700" fill={SOFT} letterSpacing="2">
        {POSITION_LABELS[player.position]}
      </text>
      {player.shirtNumber != null && (
        <text x="40" y="152" fontSize="16" fontWeight="600" fill={SOFT}>
          #{player.shirtNumber}
        </text>
      )}

      {/* Arma */}
      <g transform={`translate(${W - 36 - 84} 36)`}>
        <CardCrest club={club} crestImage={crestImage} />
      </g>

      {/* Ad */}
      <text x={W / 2} y="214" textAnchor="middle" fontSize="18" fill={SOFT}>
        {player.firstName}
      </text>
      <text
        x={W / 2}
        y="250"
        textAnchor="middle"
        fontSize={nameSize(player.lastName)}
        fontWeight="800"
        fill={INK}
        letterSpacing="1"
      >
        {player.lastName.toLocaleUpperCase("tr")}
      </text>
      <text x={W / 2} y="276" textAnchor="middle" fontSize="14" fill={SOFT}>
        {club?.name ?? "Serbest oyuncu"} · {player.age} yaş
      </text>

      {/* Altıgen */}
      {[5, 10, 15, 20].map((v) => (
        <polygon
          key={v}
          points={poly(
            profile.map(() => v),
            scale,
          )}
          fill="none"
          stroke="rgba(255,255,255,0.16)"
        />
      ))}
      <polygon
        points={poly(
          profile.map((p) => p.value),
          scale,
        )}
        fill={ACCENT}
        fillOpacity="0.35"
        stroke={ACCENT}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {profile.map((p, i) => {
        const [x, y] = at(i, n, RADAR.r + 22);
        const dx = Math.cos(angle(i, n));
        const dy = Math.sin(angle(i, n));
        const anchor = Math.abs(dx) < 0.1 ? "middle" : dx > 0 ? "start" : "end";
        const top = dy < -0.9 ? y - 14 : dy > 0.9 ? y + 4 : y - 6;
        return (
          <g key={p.key}>
            <text x={x} y={top} textAnchor={anchor} fontSize="12" fill={SOFT}>
              {p.label}
            </text>
            <text x={x} y={top + 18} textAnchor={anchor} fontSize="18" fontWeight="800" fill={INK}>
              {displayAttribute(p.value)}
            </text>
          </g>
        );
      })}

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

/** Oyuncu kartı dosya adı: "kagz-ad-soyad.png" (Türkçe harfler sadeleşir). */
export function cardFileName(player: Pick<PlayerPublic, "firstName" | "lastName">) {
  const slug = `${player.firstName}-${player.lastName}`
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `kagz-${slug || "oyuncu"}.png`;
}

/** Oyuncu sayfasındaki "Kart" düğmesi ve önizleme penceresi. */
export function ShareCardButton({ player, club }: { player: PlayerPublic; club: CardClub | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Share2 className="size-4" aria-hidden /> Kart
      </Button>
      {open && <ShareCardDialog player={player} club={club} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Kart arması (84 px kare): yüklenen görsel, şablon arma ya da kısa ad. */
export function CardCrest({
  club,
  crestImage,
}: {
  club: CardClub | null;
  crestImage?: string | null;
}) {
  return (
    <>
      {club?.crest?.kind === "image" && crestImage ? (
        <image href={crestImage} width="84" height="84" preserveAspectRatio="xMidYMid meet" />
      ) : club?.crest?.kind === "template" ? (
        <g transform="scale(1.3125)">
          <path
            d={CREST_SHAPES[club.crest.shape]}
            fill={club.primaryColor}
            stroke={club.secondaryColor}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <SymbolMark
            symbol={club.crest.symbol}
            color={club.secondaryColor}
            shortName={club.shortName}
          />
        </g>
      ) : club ? (
        <>
          <rect
            width="84"
            height="60"
            y="12"
            rx="10"
            fill={club.primaryColor}
            stroke={club.secondaryColor}
            strokeWidth="3"
          />
          <text
            x="42"
            y="50"
            textAnchor="middle"
            fontSize="22"
            fontWeight="800"
            fill={club.secondaryColor}
          >
            {club.shortName}
          </text>
        </>
      ) : null}
    </>
  );
}

function ShareCardDialog({
  player,
  club,
  onClose,
}: {
  player: PlayerPublic;
  club: CardClub | null;
  onClose: () => void;
}) {
  return (
    <ShareImageDialog
      title="Oyuncu kartı"
      fileName={cardFileName(player)}
      shareTitle={fullName(player)}
      crestUrl={club?.crest?.kind === "image" ? club.crest.url : null}
      onClose={onClose}
    >
      {(ref, crestImage) => (
        <PlayerCardSvg
          ref={ref}
          player={player}
          club={club}
          crestImage={crestImage}
          className="block h-auto w-full max-w-[18rem]"
        />
      )}
    </ShareImageDialog>
  );
}
