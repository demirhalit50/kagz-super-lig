import type { CrestShape, CrestSymbol, Crest as CrestValue } from "@kagz/shared";
import { cn } from "@/lib/utils";

/** Şablon şekilleri (64×64 görünüm alanı). Oyuncu kartı da kullanır. */
export const CREST_SHAPES: Record<CrestShape, string> = {
  shield: "M32 4 L56 12 V30 C56 45 46 54 32 60 C18 54 8 45 8 30 V12 Z",
  round: "M32 4 A28 28 0 1 1 31.99 4 Z",
  hexagon: "M32 4 L56 18 V46 L32 60 L8 46 V18 Z",
  diamond: "M32 3 L61 32 L32 61 L3 32 Z",
  pennant: "M8 6 H56 V40 L32 60 L8 40 Z",
};

export function SymbolMark({
  symbol,
  color,
  shortName,
}: {
  symbol: CrestSymbol;
  color: string;
  shortName: string;
}) {
  switch (symbol) {
    case "ball":
      return (
        <g>
          <circle cx="32" cy="31" r="11" fill="none" stroke={color} strokeWidth="3" />
          <path d="M32 25 L37 28.6 L35 34.5 H29 L27 28.6 Z" fill={color} />
        </g>
      );
    case "star":
      return (
        <path
          d="M32 17 L35.8 26.6 L46 27.2 L38.1 33.6 L40.7 43.6 L32 38 L23.3 43.6 L25.9 33.6 L18 27.2 L28.2 26.6 Z"
          fill={color}
        />
      );
    case "crown":
      return <path d="M18 40 L19.5 22 L26 30 L32 19 L38 30 L44.5 22 L46 40 Z" fill={color} />;
    case "bolt":
      return <path d="M36 14 L22 34 H31 L28 48 L43 27 H34 Z" fill={color} />;
    case "wave":
      return (
        <g fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round">
          <path d="M16 26 C21 21 26 31 32 26 C38 21 43 31 48 26" />
          <path d="M16 36 C21 31 26 41 32 36 C38 31 43 41 48 36" />
        </g>
      );
    case "mountain":
      return <path d="M14 42 L26 21 L32 30 L38 23 L50 42 Z" fill={color} />;
    case "flame":
      return (
        <path
          d="M32 14 C34 22 42 25 42 34 C42 40 37.5 45 32 45 C26.5 45 22 40 22 34 C22 29 25 26 27 24 C27 28 29 30 31 30 C30 25 30 19 32 14 Z"
          fill={color}
        />
      );
    case "initials":
      return (
        <text
          x="32"
          y="37"
          textAnchor="middle"
          fontFamily="Space Grotesk, sans-serif"
          fontWeight="700"
          fontSize={shortName.length > 3 ? 14 : 17}
          fill={color}
        >
          {shortName}
        </text>
      );
  }
}

/** Şablon arma: kulübün ana rengi zemin, ikinci rengi kenar ve sembol. */
export function CrestTemplateView({
  shape,
  symbol,
  primary,
  secondary,
  shortName,
  className,
  title,
}: {
  shape: CrestShape;
  symbol: CrestSymbol;
  primary: string;
  secondary: string;
  shortName: string;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("size-12", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path
        d={CREST_SHAPES[shape]}
        fill={primary}
        stroke={secondary}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <SymbolMark symbol={symbol} color={secondary} shortName={shortName} />
    </svg>
  );
}

/** Kulübün arması: şablon ya da yüklenmiş PNG. */
export function CrestView({
  crest,
  club,
  className,
  title,
}: {
  crest: CrestValue;
  club: { shortName: string; primaryColor: string; secondaryColor: string };
  className?: string;
  title?: string;
}) {
  if (crest.kind === "image") {
    return (
      <img
        src={crest.url}
        alt={title ?? ""}
        className={cn("size-12 object-contain", className)}
        draggable={false}
      />
    );
  }
  return (
    <CrestTemplateView
      shape={crest.shape}
      symbol={crest.symbol}
      primary={club.primaryColor}
      secondary={club.secondaryColor}
      shortName={club.shortName}
      className={className}
      title={title}
    />
  );
}
