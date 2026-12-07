import { FACILITY_LABELS, FACILITY_MAX_LEVEL, type FacilityAnyKind } from "@kagz/shared";
import { cn } from "@/lib/utils";

/**
 * Tesis illüstrasyonları (kendi çizimimiz, SVG): seviye arttıkça tesis büyür ve ayrıntılanır.
 * Görsel yalnızca `kind` ve `level`'dan üretilir; sunucudan görsel kimliği gelmez. Renkler Tailwind
 * tema değişkenlerinden (`fill-pitch`, `fill-home` …). İnşaat sürüyorsa sağda bir vinç çizilir.
 */
export function FacilityArt({
  kind,
  level,
  building = false,
  className,
}: {
  kind: FacilityAnyKind;
  level: number;
  /** İnşaat sürüyor mu (vinç çizilir). */
  building?: boolean;
  className?: string;
}) {
  const l = Math.min(FACILITY_MAX_LEVEL, Math.max(1, Math.round(level)));
  return (
    <svg
      viewBox="0 0 320 150"
      role="img"
      aria-label={`${FACILITY_LABELS[kind]}, ${l}. seviye${building ? ", inşaat sürüyor" : ""}`}
      className={cn("block h-auto w-full rounded-md bg-surface-2", className)}
      data-level={l}
    >
      {kind === "stadium" ? (
        <Stadium level={l} />
      ) : kind === "academy" ? (
        <Academy level={l} />
      ) : (
        <ScoutNetwork level={l} />
      )}
      {building && <Crane />}
    </svg>
  );
}

const at = (level: number, values: readonly number[]) => values[level - 1] ?? values[0]!;

/** Oturma sıraları: bir çokgenin içine yatay çizgiler. */
function Rows({ x0, x1, top, bottom }: { x0: number; x1: number; top: number; bottom: number }) {
  const ys: number[] = [];
  for (let y = top + 3; y < bottom - 1; y += 3.5) ys.push(y);
  return (
    <g className="stroke-background/35" strokeWidth={0.8}>
      {ys.map((y) => (
        <line key={y} x1={x0} x2={x1} y1={y} y2={y} />
      ))}
    </g>
  );
}

function Floodlight({
  x,
  base,
  top,
  glow,
}: {
  x: number;
  base: number;
  top: number;
  glow: boolean;
}) {
  return (
    <g>
      {glow && <circle cx={x} cy={top} r={10} className="fill-warning/20" />}
      <line x1={x} x2={x} y1={base} y2={top} className="stroke-muted" strokeWidth={1.5} />
      <rect x={x - 5} y={top - 3} width={10} height={4} rx={1} className="fill-warning" />
    </g>
  );
}

/** Stadyum: 1'de tek küçük tribün, 5'te çatılı, iki katlı, dört yanı kapalı bir arena. */
function Stadium({ level }: { level: number }) {
  const backH = at(level, [12, 16, 22, 30, 38]);
  const [bx0, bx1] = level === 1 ? [128, 192] : [98, 222];
  const backTop = 84 - backH;
  const frontH = at(level, [0, 6, 8, 10, 12]);
  const sideW = at(level, [0, 0, 18, 24, 30]);
  return (
    <g>
      <rect x={0} y={112} width={320} height={38} className="fill-pitch-dark/50" />
      {/* Arka tribün */}
      <polygon
        points={`${bx0},84 ${bx1},84 ${bx1 + 4},${backTop} ${bx0 - 4},${backTop}`}
        className="fill-home/60"
      />
      <Rows x0={bx0 - 2} x1={bx1 + 2} top={backTop} bottom={84} />
      {level >= 4 && (
        <line
          x1={bx0 - 3}
          x2={bx1 + 3}
          y1={backTop + backH / 2}
          y2={backTop + backH / 2}
          className="stroke-background"
          strokeWidth={2}
        />
      )}
      {/* Yan tribünler */}
      {sideW > 0 && (
        <>
          <polygon
            points={`104,84 74,124 ${74 - sideW},124 ${104 - sideW * 0.6},${84 - backH * 0.6}`}
            className="fill-home/45"
          />
          <polygon
            points={`216,84 246,124 ${246 + sideW},124 ${216 + sideW * 0.6},${84 - backH * 0.6}`}
            className="fill-home/45"
          />
        </>
      )}
      {/* Saha */}
      <polygon points="104,84 216,84 246,124 74,124" className="fill-pitch" />
      <g className="stroke-foreground/50" strokeWidth={1} fill="none">
        <polygon points="108,87 212,87 240,121 80,121" />
        <line x1={160} x2={160} y1={87} y2={121} />
        <ellipse cx={160} cy={104} rx={13} ry={5.5} />
        <polygon points="92,95 104,95 100,113 84,113" />
        <polygon points="216,95 228,95 236,113 220,113" />
      </g>
      {/* Ön tribün */}
      {frontH > 0 && (
        <>
          <polygon
            points={`70,124 250,124 ${254},${124 + frontH} ${66},${124 + frontH}`}
            className="fill-home/75"
          />
          <Rows x0={68} x1={252} top={124} bottom={124 + frontH} />
        </>
      )}
      {/* Çatı */}
      {level >= 4 && (
        <polygon
          points={`${bx0 - 8},${backTop - 4} ${bx1 + 8},${backTop - 4} ${bx1 + 4},${backTop + 1} ${bx0 - 4},${backTop + 1}`}
          className="fill-muted"
        />
      )}
      {level >= 5 && (
        <g className="fill-muted">
          <polygon
            points={`${74 - sideW - 4},126 ${74 - sideW},126 ${104 - sideW * 0.6},${backTop + 6} ${104 - sideW * 0.6 - 4},${backTop + 6}`}
          />
          <polygon
            points={`${246 + sideW},126 ${246 + sideW + 4},126 ${216 + sideW * 0.6 + 4},${backTop + 6} ${216 + sideW * 0.6},${backTop + 6}`}
          />
        </g>
      )}
      {/* Skorbord */}
      {level >= 4 && (
        <g>
          <rect
            x={146}
            y={backTop - 17}
            width={28}
            height={12}
            rx={1.5}
            className="fill-background"
          />
          <rect x={150} y={backTop - 14} width={8} height={6} className="fill-home" />
          <rect x={162} y={backTop - 14} width={8} height={6} className="fill-away" />
        </g>
      )}
      {/* Bayraklar */}
      {level >= 5 &&
        [bx0, 130, 190, bx1].map((x, i) => (
          <g key={x}>
            <line x1={x} x2={x} y1={backTop - 4} y2={backTop - 16} className="stroke-muted" />
            <polygon
              points={`${x},${backTop - 16} ${x + 8},${backTop - 13} ${x},${backTop - 10}`}
              className={i % 2 ? "fill-away" : "fill-home"}
            />
          </g>
        ))}
      {/* Işık direkleri */}
      {level >= 2 && (
        <>
          <Floodlight x={bx0 - 14} base={84} top={backTop - 14} glow={level >= 5} />
          <Floodlight x={bx1 + 14} base={84} top={backTop - 14} glow={level >= 5} />
        </>
      )}
      {level >= 3 && (
        <>
          <Floodlight x={36} base={140} top={backTop + 4} glow={level >= 5} />
          <Floodlight x={284} base={140} top={backTop + 4} glow={level >= 5} />
        </>
      )}
    </g>
  );
}

function Tree({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g>
      <rect x={x - 1} y={y - 4 * s} width={2} height={5 * s} className="fill-muted" />
      <circle cx={x} cy={y - 8 * s} r={6 * s} className="fill-success/60" />
    </g>
  );
}

function TrainingPitch({
  x,
  y,
  w,
  h,
  lines,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: boolean;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={2} className="fill-pitch" />
      {lines ? (
        <g className="stroke-foreground/50" strokeWidth={1} fill="none">
          <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} />
          <line x1={x + w / 2} x2={x + w / 2} y1={y + 3} y2={y + h - 3} />
          <circle cx={x + w / 2} cy={y + h / 2} r={Math.min(8, h / 4)} />
        </g>
      ) : (
        <g className="fill-warning">
          {[0.3, 0.45, 0.6, 0.75].map((f) => (
            <polygon
              key={f}
              points={`${x + w * f},${y + h / 2 + 3} ${x + w * f + 3},${y + h / 2 + 3} ${x + w * f + 1.5},${y + h / 2 - 2}`}
            />
          ))}
        </g>
      )}
      <g className="stroke-foreground" strokeWidth={1.2} fill="none">
        <path d={`M${x + 4} ${y + h / 2 - 5} h-3 v10 h3`} />
        <path d={`M${x + w - 4} ${y + h / 2 - 5} h3 v10 h-3`} />
      </g>
    </g>
  );
}

function Windows({
  x,
  y,
  cols,
  rows,
  glass,
}: {
  x: number;
  y: number;
  cols: number;
  rows: number;
  glass: boolean;
}) {
  const cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      cells.push(
        <rect
          key={`${r}-${c}`}
          x={x + c * 10}
          y={y + r * 12}
          width={glass ? 8 : 6}
          height={glass ? 9 : 6}
          className={glass ? "fill-home/45" : "fill-warning/70"}
        />,
      );
  return <g>{cells}</g>;
}

/** Altyapı: 1'de bir kulübe ve tek antrenman sahası, 5'te kampüs (ana bina, yurt, üç saha). */
function Academy({ level }: { level: number }) {
  const b = [
    { x: 30, w: 36, h: 18, cols: 0, rows: 0 },
    { x: 22, w: 56, h: 26, cols: 5, rows: 1 },
    { x: 18, w: 66, h: 40, cols: 6, rows: 2 },
    { x: 14, w: 84, h: 52, cols: 8, rows: 3 },
    { x: 14, w: 84, h: 52, cols: 8, rows: 3 },
  ][level - 1]!;
  const base = 100;
  const top = base - b.h;
  return (
    <g>
      <rect x={0} y={96} width={320} height={54} className="fill-pitch-dark/50" />
      {level >= 2 && <TrainingPitch x={150} y={74} w={140} h={20} lines={level >= 3} />}
      <TrainingPitch x={130} y={104} w={170} h={36} lines={level >= 2} />
      {level >= 4 && <TrainingPitch x={14} y={110} w={100} h={30} lines />}
      {level >= 4 && (
        <rect x={130} y={141} width={170} height={6} rx={1} className="fill-home/60" />
      )}
      {level >= 5 && (
        <>
          <rect x={102} y={74} width={34} height={26} className="fill-surface" />
          <Windows x={106} y={78} cols={3} rows={2} glass={false} />
        </>
      )}
      {/* Ana bina */}
      <rect x={b.x} y={top} width={b.w} height={b.h} className="fill-surface" />
      {level === 1 ? (
        <>
          <polygon
            points={`${b.x - 3},${top} ${b.x + b.w + 3},${top} ${b.x + b.w / 2},${top - 10}`}
            className="fill-away/70"
          />
          <rect
            x={b.x + b.w / 2 - 4}
            y={base - 11}
            width={8}
            height={11}
            className="fill-background"
          />
        </>
      ) : (
        <>
          <rect x={b.x - 2} y={top - 3} width={b.w + 4} height={3} className="fill-muted" />
          <Windows x={b.x + 5} y={top + 5} cols={b.cols} rows={b.rows} glass={level >= 4} />
          <rect
            x={b.x + b.w / 2 - 5}
            y={base - 12}
            width={10}
            height={12}
            className="fill-background"
          />
        </>
      )}
      {level >= 5 && (
        <g>
          <rect x={b.x + 8} y={top - 13} width={b.w - 16} height={9} rx={1} className="fill-home" />
          <text
            x={b.x + b.w / 2}
            y={top - 6.5}
            textAnchor="middle"
            className="fill-background text-[7px] font-semibold"
          >
            AKADEMİ
          </text>
          <line
            x1={b.x + b.w + 4}
            x2={b.x + b.w + 4}
            y1={base}
            y2={top - 14}
            className="stroke-muted"
          />
          <polygon
            points={`${b.x + b.w + 4},${top - 14} ${b.x + b.w + 16},${top - 10} ${b.x + b.w + 4},${top - 6}`}
            className="fill-away"
          />
        </g>
      )}
      {/* Ağaçlar */}
      {[
        { x: 112, y: 100, from: 1 },
        { x: 8, y: 100, from: 3 },
        { x: 300, y: 96, from: 3 },
        { x: 140, y: 98, from: 4 },
        { x: 124, y: 146, from: 5 },
      ]
        .filter((t) => level >= t.from)
        .map((t) => (
          <Tree key={`${t.x}-${t.y}`} x={t.x} y={t.y} />
        ))}
      {level >= 5 && (
        <>
          <Floodlight x={136} base={104} top={86} glow={false} />
          <Floodlight x={296} base={104} top={86} glow={false} />
        </>
      )}
    </g>
  );
}

/** Uzak bağlantı noktaları (merkezden uzaklık sırasıyla açılır). */
const SCOUT_PINS = [
  { x: 98, y: 52 },
  { x: 222, y: 108 },
  { x: 236, y: 44 },
  { x: 74, y: 112 },
  { x: 280, y: 78 },
  { x: 36, y: 64 },
  { x: 176, y: 22 },
  { x: 140, y: 132 },
];

/** Scout ağı: harita üzerinde merkez ofis; seviye arttıkça bağlantı, radar halkası ve uydu artar. */
function ScoutNetwork({ level }: { level: number }) {
  const pins = SCOUT_PINS.slice(0, at(level, [1, 2, 4, 6, 8]));
  const hq = { x: 160, y: 80 };
  return (
    <g>
      {/* Izgara ve kıtalar */}
      <g className="stroke-border" strokeWidth={0.8}>
        {[30, 60, 90, 120].map((y) => (
          <line key={`h${y}`} x1={0} x2={320} y1={y} y2={y} />
        ))}
        {[40, 80, 120, 160, 200, 240, 280].map((x) => (
          <line key={`v${x}`} x1={x} x2={x} y1={0} y2={150} />
        ))}
      </g>
      <g className="fill-pitch/45">
        <path d="M20 40 C40 20 90 24 120 38 C140 48 130 70 110 76 C90 84 60 92 40 84 C18 76 8 56 20 40 Z" />
        <path d="M150 50 C170 34 214 30 250 40 C286 50 300 72 288 92 C276 112 240 120 210 114 C180 108 144 92 140 74 C138 64 142 56 150 50 Z" />
        <path d="M50 104 C70 96 110 100 124 112 C134 122 120 138 96 140 C72 142 46 132 42 120 C40 112 44 106 50 104 Z" />
      </g>
      {/* Radar halkaları */}
      <g fill="none" className="stroke-home/35" strokeWidth={1}>
        {Array.from({ length: level }, (_, i) => (
          <circle key={i} cx={hq.x} cy={hq.y} r={14 + i * 14} />
        ))}
      </g>
      {/* Bağlantılar */}
      <g className="stroke-away/70" strokeWidth={1.2} strokeDasharray="3 3" fill="none">
        {pins.map((p) => (
          <path
            key={`${p.x}-${p.y}`}
            d={`M${hq.x} ${hq.y} Q${(hq.x + p.x) / 2} ${Math.min(hq.y, p.y) - 18} ${p.x} ${p.y}`}
          />
        ))}
      </g>
      {pins.map((p) => (
        <g key={`p${p.x}-${p.y}`}>
          <circle cx={p.x} cy={p.y} r={4.5} className="fill-away" />
          <circle cx={p.x} cy={p.y} r={1.8} className="fill-background" />
        </g>
      ))}
      {/* Merkez ofis */}
      <path
        d={`M${hq.x} ${hq.y + 10} C${hq.x - 12} ${hq.y - 2} ${hq.x - 10} ${hq.y - 16} ${hq.x} ${hq.y - 16} C${hq.x + 10} ${hq.y - 16} ${hq.x + 12} ${hq.y - 2} ${hq.x} ${hq.y + 10} Z`}
        className="fill-home"
      />
      <circle cx={hq.x} cy={hq.y - 6} r={4} className="fill-background" />
      {/* Dürbün (3+) */}
      {level >= 3 && (
        <g className="fill-foreground/80">
          <circle cx={24} cy={128} r={7} />
          <circle cx={40} cy={128} r={7} />
          <rect x={28} y={122} width={8} height={5} />
          <circle cx={24} cy={128} r={3.5} className="fill-home/70" />
          <circle cx={40} cy={128} r={3.5} className="fill-home/70" />
        </g>
      )}
      {/* Uydu (5) */}
      {level >= 5 && (
        <g transform="translate(276 22) rotate(-20)">
          <rect x={-5} y={-5} width={10} height={10} className="fill-muted" />
          <rect x={-22} y={-3} width={15} height={6} className="fill-home/70" />
          <rect x={7} y={-3} width={15} height={6} className="fill-home/70" />
          <path d="M0 5 L-4 14 M0 5 L4 14" className="stroke-muted" />
        </g>
      )}
    </g>
  );
}

/** İnşaat vinci (inşaat sürerken). */
function Crane() {
  return (
    <g aria-hidden>
      <g className="stroke-warning" strokeWidth={2} fill="none">
        <line x1={300} x2={300} y1={148} y2={16} />
        <line x1={300} x2={236} y1={18} y2={18} />
        <line x1={300} x2={312} y1={18} y2={18} />
        <line x1={300} x2={268} y1={10} y2={18} />
      </g>
      <line x1={250} x2={250} y1={18} y2={48} className="stroke-muted" strokeWidth={1} />
      <rect x={244} y={48} width={12} height={8} className="fill-warning" />
      <rect x={307} y={18} width={8} height={8} className="fill-muted" />
    </g>
  );
}
