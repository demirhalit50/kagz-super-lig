import { memo, createContext, useContext } from "react";
import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type Club,
  type Mascot,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";
import { cn } from "@/lib/utils";

/**
 * Yukarıdan bakılan 2D saha (SVG, desimetre koordinatları). Ev sahibi soldan sağa hücum eder.
 * Oyuncular numaralı yuvarlaklar; ev sahibi mavi, deplasman turuncu.
 * Topa sahip oyuncunun etrafında beyaz bir halka çizilir.
 */
/** Takımların forma rengini değiştirir (ör. pembe forma trolü). Varsayılan: tema renkleri. */
export const KitColorsContext = createContext<Partial<Record<Side, string>>>({});

/**
 * Ev sahibinin maskotu (GAME_DESIGN › Kulüp maskotu ve sloganı): 2D sahada ev sahibi tribünü
 * tarafında (sol alt köşe) küçük durur. Maskotu yoksa null.
 */
export const StandMascotContext = createContext<{
  mascot: Mascot;
  club: Pick<Club, "primaryColor" | "secondaryColor">;
} | null>(null);

export const Pitch = memo(function Pitch({
  frame,
  lineups,
  carrier,
  className,
}: {
  frame: PositionFrame | null;
  lineups: MatchLineups | null;
  carrier?: { side: Side; slot: number } | null;
  className?: string;
}) {
  return (
    <svg
      viewBox={`-20 -20 ${L + 40} ${W + 40}`}
      className={cn("block h-auto w-full rounded-lg", className)}
      role="img"
      aria-label="Saha"
    >
      <PitchMarkings />

      {frame && (
        <>
          <Players
            coords={frame.home}
            side="home"
            lineup={lineups?.home}
            carrierSlot={carrier?.side === "home" ? carrier.slot : null}
          />
          <Players
            coords={frame.away}
            side="away"
            lineup={lineups?.away}
            carrierSlot={carrier?.side === "away" ? carrier.slot : null}
          />
          <circle
            cx={frame.ball[0]}
            cy={frame.ball[1]}
            r={8}
            fill="#fff"
            stroke="#0E141B"
            strokeWidth={2}
          />
        </>
      )}
    </svg>
  );
});

/**
 * Sahanın zemini ve çizgileri (desimetre koordinatları, `viewBox` −20…L+20 × −20…W+20). 2D maç
 * ekranı ve maç raporundaki haritalar (şut haritası, ısı haritası) kullanır.
 */
export function PitchMarkings() {
  return (
    <>
      <rect x={-20} y={-20} width={L + 40} height={W + 40} className="fill-pitch-dark" />
      {Array.from({ length: 10 }, (_, i) => (
        <rect
          key={i}
          x={(i * L) / 10}
          y={0}
          width={L / 10}
          height={W}
          className={i % 2 ? "fill-pitch" : "fill-pitch-dark"}
        />
      ))}
      <g fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={3}>
        <rect x={0} y={0} width={L} height={W} />
        <line x1={L / 2} y1={0} x2={L / 2} y2={W} />
        <circle cx={L / 2} cy={W / 2} r={91.5} />
        <rect x={0} y={(W - 403) / 2} width={165} height={403} />
        <rect x={L - 165} y={(W - 403) / 2} width={165} height={403} />
        <rect x={0} y={(W - 183) / 2} width={55} height={183} />
        <rect x={L - 55} y={(W - 183) / 2} width={55} height={183} />
        <rect x={-12} y={(W - 73) / 2} width={12} height={73} />
        <rect x={L} y={(W - 73) / 2} width={12} height={73} />
      </g>
    </>
  );
}

function Players({
  coords,
  side,
  lineup,
  carrierSlot,
}: {
  coords: number[];
  side: Side;
  lineup?: MatchLineups["home"];
  carrierSlot: number | null;
}) {
  const kits = useContext(KitColorsContext);
  const fill = kits[side] ?? (side === "home" ? "var(--color-home)" : "var(--color-away)");
  const dots = [];
  for (let i = 0; i < coords.length; i += 2) {
    const slot = i / 2;
    const number = lineup?.[slot]?.shirtNumber ?? slot + 1;
    dots.push(
      <g key={slot} transform={`translate(${coords[i]} ${coords[i + 1]})`}>
        {slot === carrierSlot && (
          <circle r={25} fill="none" stroke="#fff" strokeWidth={3} opacity={0.9} />
        )}
        <circle
          r={17}
          fill={fill}
          stroke="#0E141B"
          strokeWidth={2.5}
          opacity={slot === 0 ? 0.8 : 1}
        />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={17}
          fontWeight={700}
          fill="#0E141B"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {number}
        </text>
      </g>,
    );
  }
  return <g>{dots}</g>;
}
