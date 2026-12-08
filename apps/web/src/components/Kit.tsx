import { contrastColor, type KitCollar, type KitDesign, type KitPattern } from "@kagz/shared";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

/** Forma deseni: gövdenin içine çizilen ikinci renk şekilleri (24×24 görünüm alanı). */
function PatternShapes({ pattern, color }: { pattern: KitPattern; color: string }) {
  switch (pattern) {
    case "verticalStripes":
      return (
        <g fill={color}>
          {[5, 9.5, 14, 18.5].map((x) => (
            <rect key={x} x={x} y={0} width={2.2} height={24} />
          ))}
        </g>
      );
    case "horizontalStripes":
      return (
        <g fill={color}>
          {[6, 10.5, 15, 19.5].map((y) => (
            <rect key={y} x={0} y={y} width={24} height={2.2} />
          ))}
        </g>
      );
    case "halves":
      return <rect x={12} y={0} width={12} height={24} fill={color} />;
    case "sash":
      return <polygon points="4,4 9,4 22,22 17,22" fill={color} />;
    case "chestBand":
      return <rect x={0} y={9} width={24} height={4} fill={color} />;
    default:
      return null;
  }
}

/** Forma gövdesi: kısa kollu tişört silueti. */
const SHIRT =
  "M8 2.5 L4 4.5 L1.5 9 L5 10.8 L6 9.2 L6 21.5 L18 21.5 L18 9.2 L19 10.8 L22.5 9 L20 4.5 L16 2.5 C15 4.2 13.6 5 12 5 C10.4 5 9 4.2 8 2.5 Z";

/** Kulüp forması: ana renk zemin, ikinci renk desen ve yaka. */
export function Kit({
  primary,
  secondary,
  pattern = "plain",
  className,
  title,
}: {
  primary: string;
  secondary: string;
  pattern?: KitPattern;
  className?: string;
  /** Erişilebilir ad; verilmezse süs sayılır. */
  title?: string;
}) {
  const clip = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-12", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <clipPath id={clip}>
          <path d={SHIRT} />
        </clipPath>
      </defs>
      <path d={SHIRT} fill={primary} />
      <g clipPath={`url(#${clip})`}>
        <PatternShapes pattern={pattern} color={secondary} />
      </g>
      <path
        d="M8 2.5 C9 4.2 10.4 5 12 5 C13.6 5 15 4.2 16 2.5"
        fill="none"
        stroke={secondary}
        strokeWidth={1.2}
      />
      <path d={SHIRT} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.6} />
    </svg>
  );
}

/** Yaka rengi: desen rengi; desen zeminle aynıysa (düz forma) numara rengi. */
export function collarColorOf(kit: Pick<KitDesign, "base" | "patternColor" | "numberColor">) {
  return kit.patternColor === kit.base ? kit.numberColor : kit.patternColor;
}

/** Kollar (gövdenin üstüne, kol rengiyle). */
const SLEEVES =
  "M8 2.5 L4 4.5 L1.5 9 L5 10.8 L6.4 8.6 L7 4.2 Z M16 2.5 L20 4.5 L22.5 9 L19 10.8 L17.6 8.6 L17 4.2 Z";

function Collar({ collar, color }: { collar: KitCollar; color: string }) {
  if (collar === "v") {
    return (
      <path
        d="M8 2.5 L12 7.2 L16 2.5"
        fill="none"
        stroke={color}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    );
  }
  if (collar === "polo") {
    return (
      <g fill={color} stroke={color}>
        <polygon points="8,2.5 12,5 10.2,6.6" strokeWidth={0.4} strokeLinejoin="round" />
        <polygon points="16,2.5 12,5 13.8,6.6" strokeWidth={0.4} strokeLinejoin="round" />
        <line x1={12} y1={5} x2={12} y2={8.5} strokeWidth={0.7} />
      </g>
    );
  }
  return (
    <path
      d="M8 2.5 C9 4.2 10.4 5 12 5 C13.6 5 15 4.2 16 2.5"
      fill="none"
      stroke={color}
      strokeWidth={1.2}
    />
  );
}

/**
 * Tasarlanmış forma (GAME_DESIGN › Forma tasarımı): zemin, desen, kol rengi, yaka ve isteğe bağlı
 * göğüs numarası. Yüklenen görsel burada çizilmez (vitrin `KitShowcase`, sahadaki oyuncu
 * `PlayerKit` onu ayrıca gösterir).
 */
export function KitView({
  kit,
  number,
  className,
  title,
}: {
  kit: KitDesign;
  /** Önizlemede göğüste gösterilecek numara. */
  number?: number;
  className?: string;
  title?: string;
}) {
  const clip = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-12", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <clipPath id={clip}>
          <path d={SHIRT} />
        </clipPath>
      </defs>
      <path d={SHIRT} fill={kit.base} />
      <g clipPath={`url(#${clip})`}>
        <PatternShapes pattern={kit.pattern} color={kit.patternColor} />
        <path d={SLEEVES} fill={kit.sleeveColor} />
      </g>
      <Collar collar={kit.collar} color={collarColorOf(kit)} />
      {number !== undefined && (
        <text
          x={12}
          y={15.2}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={6}
          fontWeight={700}
          fill={kit.numberColor}
          style={{ fontFamily: "var(--font-display)" }}
        >
          {number}
        </text>
      )}
      <path d={SHIRT} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.6} />
    </svg>
  );
}

/** Formanın vitrini: yüklenen görsel varsa o, yoksa şablon. */
export function KitShowcase({
  kit,
  label,
  className,
  withNumber = true,
}: {
  kit: KitDesign;
  label: string;
  className?: string;
  /** Şablonda göğüste 10 numara (küçük boyutlarda kapatılır). */
  withNumber?: boolean;
}) {
  return kit.imageUrl ? (
    <img src={kit.imageUrl} alt={label} className={cn("object-contain", className)} />
  ) : (
    <KitView
      kit={kit}
      number={withNumber ? 10 : undefined}
      className={cn("text-foreground", className)}
      title={label}
    />
  );
}

/**
 * Sahadaki oyuncunun forması (taktik ekranı ilk 11, maç önü muhtemel 11'ler; kullanıcı isteği
 * 2026-12-08): ön yüz görseli yüklendiyse o, göğsüne forma numarası basılır; yoksa ya da görsel
 * açılamazsa şablon. Süstür: oyuncunun adı ve numarası düğmenin etiketindedir.
 */
export function PlayerKit({
  kit,
  number,
  className,
}: {
  kit: KitDesign;
  number?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!kit.imageUrl || failed === kit.imageUrl) {
    return <KitView kit={kit} number={number} className={className} />;
  }
  const src = kit.imageUrl;
  return (
    <span className={cn("relative inline-flex size-12", className)} aria-hidden="true">
      <img
        src={src}
        alt=""
        draggable={false}
        onError={() => setFailed(src)}
        className="size-full object-contain"
      />
      {number !== undefined && (
        <svg viewBox="0 0 24 24" className="absolute inset-0 size-full">
          <text
            x={12}
            y={15.2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={6}
            fontWeight={700}
            fill={kit.numberColor}
            stroke={contrastColor(kit.numberColor)}
            strokeOpacity={0.6}
            strokeWidth={0.7}
            paintOrder="stroke"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {number}
          </text>
        </svg>
      )}
    </span>
  );
}
