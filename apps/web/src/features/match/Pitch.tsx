import { memo, createContext, useContext, type KeyboardEvent, type MouseEvent } from "react";
import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type Club,
  type KitDesign,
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
 * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı): oyuncular formanın zemin renginde,
 * numaralar numara renginde çizilir. Trol rengi (`KitColorsContext`) bunu ezer. Yoksa tema renkleri.
 */
export const WornKitsContext = createContext<Record<Side, KitDesign> | null>(null);

/**
 * Ev sahibinin maskotu (GAME_DESIGN › Kulüp maskotu ve sloganı): 2D sahada ev sahibi tribünü
 * tarafında (sol alt köşe) küçük durur. Maskotu yoksa null.
 */
export const StandMascotContext = createContext<{
  mascot: Mascot;
  club: Pick<Club, "primaryColor" | "secondaryColor">;
} | null>(null);

/** Sahada seçilen oyuncu (takım ve yuva). */
export interface PitchSlot {
  side: Side;
  slot: number;
}

export const Pitch = memo(function Pitch({
  frame,
  lineups,
  carrier,
  picked,
  onPick,
  sentOff,
  booked,
  className,
}: {
  frame: PositionFrame | null;
  lineups: MatchLineups | null;
  carrier?: PitchSlot | null;
  /**
   * Kırmızı kart görüp atılan oyuncular (id): kenara yürürken soluk çizilir, seçilemez; kenar
   * çizgisine varınca sahadan kalkar.
   */
  sentOff?: ReadonlySet<string>;
  /** Sarı kart görenler (id): forma yuvarlağının köşesinde küçük sarı kart. */
  booked?: ReadonlySet<string>;
  /** Dokunularak seçilen oyuncu: etrafında sarı halka. */
  picked?: PitchSlot | null;
  /** Verilirse oyuncular dokunulabilir olur (özellik kartı). */
  onPick?: (slot: PitchSlot) => void;
  className?: string;
}) {
  const isOff = (side: Side, slot: number) => {
    const id = lineups?.[side][slot]?.playerId;
    return !!id && !!sentOff?.has(id);
  };
  // Dokunuş en yakın oyuncuya gider (küçük sahnede parmakla seçilebilsin diye geniş alan).
  const pick =
    onPick && frame
      ? (e: MouseEvent<SVGSVGElement>) => {
          const dot = (e.target as Element).closest?.("[data-slot]");
          if (dot) {
            onPick({
              side: dot.getAttribute("data-side") as Side,
              slot: Number(dot.getAttribute("data-slot")),
            });
            return;
          }
          const ctm = e.currentTarget.getScreenCTM?.();
          if (!ctm) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
          const hit = nearestPlayer(frame, p.x, p.y, PICK_RADIUS, isOff);
          if (hit) onPick(hit);
        }
      : undefined;

  return (
    <svg
      viewBox={`-20 -20 ${L + 40} ${W + 40}`}
      className={cn("block h-auto w-full rounded-lg", className)}
      role={onPick ? "group" : "img"}
      aria-label={onPick ? "Saha: oyuncuya dokun, özellikleri açılır" : "Saha"}
      onClick={pick}
    >
      <PitchMarkings />

      {frame && (
        <>
          <Players
            coords={frame.home}
            side="home"
            lineup={lineups?.home}
            carrierSlot={carrier?.side === "home" ? carrier.slot : null}
            pickedSlot={picked?.side === "home" ? picked.slot : null}
            onPick={onPick}
            isOff={(slot) => isOff("home", slot)}
            isBooked={(slot) => !!booked?.has(lineups?.home[slot]?.playerId ?? "")}
          />
          <Players
            coords={frame.away}
            side="away"
            lineup={lineups?.away}
            carrierSlot={carrier?.side === "away" ? carrier.slot : null}
            pickedSlot={picked?.side === "away" ? picked.slot : null}
            onPick={onPick}
            isOff={(slot) => isOff("away", slot)}
            isBooked={(slot) => !!booked?.has(lineups?.away[slot]?.playerId ?? "")}
          />
          <Ball x={frame.ball[0]} y={frame.ball[1]} height={frame.ballHeight ?? 0} />
        </>
      )}
    </svg>
  );
});

/** Havadaki top: yükseldikçe büyür ve biraz yukarı kalkar, gölgesi yerdeki noktada kalır. */
const BALL_R = 8;
/** Yükseklik (dm) başına büyüme: 9 m'de top yaklaşık iki katı. */
const BALL_GROW = 1 / 90;
/** Yükseklik (dm) başına yukarı kayma (sahada derinlik hissi). */
const BALL_LIFT = 0.35;

export function Ball({ x, y, height }: { x: number; y: number; height: number }) {
  const h = Math.max(0, height);
  return (
    <>
      {h > 0 && (
        <ellipse
          cx={x}
          cy={y}
          rx={BALL_R + 2}
          ry={BALL_R * 0.7}
          fill="#000"
          fillOpacity={Math.max(0.15, 0.4 - h / 300)}
        />
      )}
      <circle
        cx={x}
        cy={y - h * BALL_LIFT}
        r={BALL_R * (1 + h * BALL_GROW)}
        fill="#fff"
        stroke="#0E141B"
        strokeWidth={2}
      />
    </>
  );
}

/** Ceza yayının ceza sahası çizgisini kestiği yerin orta çizgiden uzaklığı (dm). */
const ARC_DY = Math.sqrt(91.5 ** 2 - (165 - 110) ** 2);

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
        {/* Ceza yayı: penaltı noktasına 9,15 m, ceza sahasının dışında kalan kısmı. */}
        <path d={`M 165 ${W / 2 - ARC_DY} A 91.5 91.5 0 0 1 165 ${W / 2 + ARC_DY}`} />
        <path d={`M ${L - 165} ${W / 2 - ARC_DY} A 91.5 91.5 0 0 0 ${L - 165} ${W / 2 + ARC_DY}`} />
        {/* Korner yayları (1 m). */}
        <path d={`M 10 0 A 10 10 0 0 1 0 10`} />
        <path d={`M 0 ${W - 10} A 10 10 0 0 1 10 ${W}`} />
        <path d={`M ${L - 10} 0 A 10 10 0 0 0 ${L} 10`} />
        <path d={`M ${L} ${W - 10} A 10 10 0 0 0 ${L - 10} ${W}`} />
      </g>
      {/* Orta nokta ve penaltı noktaları (11 m). */}
      <g fill="rgba(255,255,255,0.55)">
        <circle cx={L / 2} cy={W / 2} r={4} />
        <circle cx={110} cy={W / 2} r={4} />
        <circle cx={L - 110} cy={W / 2} r={4} />
      </g>
    </>
  );
}

/**
 * Dokunuşun bir oyuncuya sayılacağı en büyük uzaklık (dm, 8 m). Telefonda yatay sahnede bu
 * yaklaşık 44 px çapında bir alan eder; alanlar çakışırsa en yakın oyuncu seçilir.
 */
export const PICK_RADIUS = 80;

/** Atılan oyuncu kenar çizgisinden bu kadar içerideyken (dm, 1,5 m) sahadan kalkar. */
const SENT_OFF_GONE_Y = 15;

/** Bir noktaya en yakın oyuncu (`PICK_RADIUS` içinde); yoksa null. */
export function nearestPlayer(
  frame: PositionFrame,
  x: number,
  y: number,
  radius = PICK_RADIUS,
  skip?: (side: Side, slot: number) => boolean,
): PitchSlot | null {
  let best: PitchSlot | null = null;
  let bestD = radius * radius;
  for (const side of ["home", "away"] as const) {
    const c = frame[side];
    for (let i = 0; i + 1 < c.length; i += 2) {
      if (skip?.(side, i / 2)) continue;
      const d = (c[i]! - x) ** 2 + (c[i + 1]! - y) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = { side, slot: i / 2 };
      }
    }
  }
  return best;
}

function Players({
  coords,
  side,
  lineup,
  carrierSlot,
  pickedSlot,
  onPick,
  isOff,
  isBooked,
}: {
  coords: number[];
  side: Side;
  lineup?: MatchLineups["home"];
  carrierSlot: number | null;
  pickedSlot: number | null;
  onPick?: (slot: PitchSlot) => void;
  isOff?: (slot: number) => boolean;
  isBooked?: (slot: number) => boolean;
}) {
  const kits = useContext(KitColorsContext);
  const worn = useContext(WornKitsContext);
  const troll = kits[side];
  const fill =
    troll ?? worn?.[side].base ?? (side === "home" ? "var(--color-home)" : "var(--color-away)");
  const numberFill = !troll && worn ? worn[side].numberColor : "#0E141B";
  const dots = [];
  for (let i = 0; i < coords.length; i += 2) {
    const slot = i / 2;
    const off = isOff?.(slot) ?? false;
    // Atılan oyuncu kenar çizgisine (motorda y ≈ 0,3 m) varınca çizilmez.
    if (off && coords[i + 1]! < SENT_OFF_GONE_Y) continue;
    const number = lineup?.[slot]?.shirtNumber ?? slot + 1;
    const pick = onPick && !off ? () => onPick({ side, slot }) : undefined;
    dots.push(
      <g
        key={slot}
        transform={`translate(${coords[i]} ${coords[i + 1]})`}
        {...(off && { opacity: 0.4, "aria-hidden": true })}
        {...(pick && {
          role: "button",
          tabIndex: 0,
          "aria-label": `${number} ${lineup?.[slot]?.name ?? ""}`.trim(),
          "aria-pressed": slot === pickedSlot,
          "data-side": side,
          "data-slot": slot,
          className: "cursor-pointer outline-none",
          // Fare ve dokunuş sahanın kendisinde (en yakın oyuncu); burada yalnızca klavye.
          onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pick();
            }
          },
        })}
      >
        {slot === pickedSlot && <circle r={28} fill="none" stroke="#FACC15" strokeWidth={5} />}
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
          fill={numberFill}
          style={{ fontFamily: "var(--font-display)" }}
        >
          {number}
        </text>
        {!off && isBooked?.(slot) && (
          <rect
            x={9}
            y={-21}
            width={8}
            height={11}
            rx={1.5}
            fill="#FACC15"
            stroke="#0E141B"
            strokeWidth={1.5}
          >
            <title>Sarı kart</title>
          </rect>
        )}
      </g>,
    );
  }
  return <g>{dots}</g>;
}
