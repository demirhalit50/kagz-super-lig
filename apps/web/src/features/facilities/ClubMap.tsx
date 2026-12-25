import {
  FACILITY_LABELS,
  type ClubFacilities,
  type Facility,
  type FacilityAnyKind,
} from "@kagz/shared";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Kulübün haritası (Burak onayı, 2026-12-25): üç tesis kuşbakışı, kendi çizimimiz. Binalar yalnızca
 * tesisin seviyesinden üretilir ve seviyeyle büyür; inşaat sürerken yanında vinç durur. Binaya
 * dokununca altındaki panel o tesisi gösterir.
 */
export function ClubMap({
  data,
  selected,
  onSelect,
}: {
  data: ClubFacilities;
  selected: FacilityAnyKind;
  onSelect: (kind: FacilityAnyKind) => void;
}) {
  const spots = [
    { facility: data.stadium, x: 195, y: 118, box: "inset-x-[14%] top-[3%] h-[52%]" },
    { facility: data.academy, x: 98, y: 322, box: "left-0 top-[59%] h-[41%] w-1/2" },
    ...(data.scoutNetwork
      ? [{ facility: data.scoutNetwork, x: 296, y: 322, box: "right-0 top-[59%] h-[41%] w-1/2" }]
      : []),
  ];
  return (
    <div
      role="group"
      aria-label="Kulüp haritası"
      className="relative -mx-4 overflow-hidden md:mx-auto md:w-full md:max-w-2xl md:rounded-2xl"
    >
      <svg viewBox="0 -30 390 450" className="block w-full" aria-hidden>
        <defs>
          <linearGradient id="map-grass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1f6b34" />
            <stop offset="1" stopColor="#15512a" />
          </linearGradient>
        </defs>
        <rect y="-30" width="390" height="450" fill="url(#map-grass)" />
        {/* Yollar: stadyumdan aşağı iner, iki tesise ayrılır. */}
        {[
          ["#3d4552", 26, undefined],
          ["#e8edf5", 1.4, "8 8"],
        ].map(([stroke, width, dash], i) => (
          <path
            key={i}
            d="M195 190V262M195 262L-20 385M195 262L410 385M195 262V440"
            fill="none"
            stroke={stroke as string}
            strokeWidth={width as number}
            strokeDasharray={dash as string | undefined}
            strokeLinejoin="round"
          />
        ))}
        {TREES.map(([x, y, r], i) => (
          <Tree key={i} x={x} y={y} r={r} />
        ))}
        {spots.map(({ facility: f, x, y }) => {
          const Building = BUILDINGS[f.kind];
          return (
            <g key={f.kind} transform={`translate(${x} ${y})`}>
              {f.kind === selected && (
                <ellipse
                  cy={f.kind === "stadium" ? 8 : 6}
                  rx={f.kind === "stadium" ? 132 : 84}
                  ry={f.kind === "stadium" ? 76 : 48}
                  fill="#fff"
                  opacity="0.16"
                />
              )}
              <Building level={f.level} />
              {f.construction && <Crane />}
            </g>
          );
        })}
      </svg>
      {spots.map(({ facility: f, box }) => (
        <button
          key={f.kind}
          type="button"
          aria-pressed={f.kind === selected}
          aria-label={`${FACILITY_LABELS[f.kind]}, ${f.level}. seviye${f.construction ? ", inşaat sürüyor" : ""}`}
          onClick={() => onSelect(f.kind)}
          className={cn("absolute flex items-end justify-center pb-1 outline-none", box)}
        >
          <Label facility={f} selected={f.kind === selected} />
        </button>
      ))}
    </div>
  );
}

function Label({ facility: f, selected }: { facility: Facility; selected: boolean }) {
  const days = f.construction
    ? Math.max(0, Math.ceil((Date.parse(f.construction.completesAt) - Date.now()) / 86_400_000))
    : null;
  return (
    <span
      className={cn(
        "flex min-h-11 flex-col items-center justify-center rounded-full border-2 px-4 text-sm leading-tight font-bold",
        selected
          ? "border-white bg-white text-slate-900"
          : f.construction
            ? "border-warning bg-slate-950/85 text-white"
            : "border-home bg-slate-950/85 text-white",
      )}
    >
      {FACILITY_LABELS[f.kind]}
      <span className="text-xs font-medium opacity-80">
        {days === null ? `Seviye ${f.level}` : `İnşaat · ${days} gün`}
      </span>
    </span>
  );
}

/* --- Kuşbakışı çizim: x sağ aşağı, y sol aşağı, z yukarı. --- */
type Pt = readonly [number, number, number];
const project = ([x, y, z]: Pt) => `${(x - y) * 0.87},${(x + y) * 0.5 - z}`;
const Face = ({ p, fill, opacity }: { p: readonly Pt[]; fill: string; opacity?: number }) => (
  <polygon points={p.map(project).join(" ")} fill={fill} opacity={opacity} />
);

interface Tone {
  top: string;
  left: string;
  right: string;
}
const CONCRETE: Tone = { top: "#dfe7f2", left: "#8f9db3", right: "#b7c3d5" };
const BLUE: Tone = { top: "#9cc4ff", left: "#2658b8", right: "#3f7be0" };
const WARM: Tone = { top: "#ffd98a", left: "#a86a1c", right: "#d9962f" };
const VIOLET: Tone = { top: "#d9ccff", left: "#5b3fb0", right: "#7f5fdc" };

/** Kutu: köşesi (x, y), tabanı z, boyutları w × d × h. */
function Box({
  x,
  y,
  z = 0,
  w,
  d,
  h,
  tone,
}: {
  x: number;
  y: number;
  z?: number;
  w: number;
  d: number;
  h: number;
  tone: Tone;
}) {
  const t = z + h;
  return (
    <g>
      <Face
        p={[
          [x, y + d, z],
          [x + w, y + d, z],
          [x + w, y + d, t],
          [x, y + d, t],
        ]}
        fill={tone.left}
      />
      <Face
        p={[
          [x + w, y, z],
          [x + w, y + d, z],
          [x + w, y + d, t],
          [x + w, y, t],
        ]}
        fill={tone.right}
      />
      <Face
        p={[
          [x, y, t],
          [x + w, y, t],
          [x + w, y + d, t],
          [x, y + d, t],
        ]}
        fill={tone.top}
      />
    </g>
  );
}

/** Ön iki yüze pencere sıraları. */
function Windows({
  x,
  y,
  w,
  d,
  h,
  floors,
}: {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  floors: number;
}) {
  const out: ReactNode[] = [];
  const fh = h / floors;
  for (let f = 0; f < floors; f++) {
    const z0 = f * fh + fh * 0.3;
    const z1 = f * fh + fh * 0.75;
    for (let i = 0; i < 4; i++) {
      const a = 0.08 + i * 0.23;
      const lit = (f * 3 + i) % 4 !== 1;
      out.push(
        <Face
          key={`l${f}${i}`}
          p={[
            [x + w * a, y + d, z0],
            [x + w * (a + 0.15), y + d, z0],
            [x + w * (a + 0.15), y + d, z1],
            [x + w * a, y + d, z1],
          ]}
          fill={lit ? "#ffe9ad" : "#1c2740"}
        />,
        <Face
          key={`r${f}${i}`}
          p={[
            [x + w, y + d * a, z0],
            [x + w, y + d * (a + 0.15), z0],
            [x + w, y + d * (a + 0.15), z1],
            [x + w, y + d * a, z1],
          ]}
          fill={lit ? "#fff3cf" : "#26334f"}
        />,
      );
    }
  }
  return <g>{out}</g>;
}

/** Yerdeki saha: biçilmiş şeritler ve beyaz çizgiler. */
function Pitch({ x, y, w, d }: { x: number; y: number; w: number; d: number }) {
  const line = (p: readonly Pt[], close = true) => (
    <path
      d={`M${p.map(project).join("L")}${close ? "Z" : ""}`}
      fill="none"
      stroke="#fff"
      strokeWidth="1"
      opacity="0.85"
    />
  );
  const m = 4;
  const cx = x + w / 2;
  const box = (x0: number, x1: number) =>
    line([
      [x0, y + d * 0.28, 0],
      [x1, y + d * 0.28, 0],
      [x1, y + d * 0.72, 0],
      [x0, y + d * 0.72, 0],
    ]);
  return (
    <g>
      <Face
        p={[
          [x, y, 0],
          [x + w, y, 0],
          [x + w, y + d, 0],
          [x, y + d, 0],
        ]}
        fill="#2f9e48"
      />
      {[0, 2, 4, 6].map((i) => (
        <Face
          key={i}
          p={[
            [x + (w * i) / 8, y, 0],
            [x + (w * (i + 1)) / 8, y, 0],
            [x + (w * (i + 1)) / 8, y + d, 0],
            [x + (w * i) / 8, y + d, 0],
          ]}
          fill="#39b556"
        />
      ))}
      {line([
        [x + m, y + m, 0],
        [x + w - m, y + m, 0],
        [x + w - m, y + d - m, 0],
        [x + m, y + d - m, 0],
      ])}
      {line(
        [
          [cx, y + m, 0],
          [cx, y + d - m, 0],
        ],
        false,
      )}
      <ellipse
        cx={(cx - y - d / 2) * 0.87}
        cy={(cx + y + d / 2) * 0.5}
        rx={d * 0.17}
        ry={d * 0.1}
        fill="none"
        stroke="#fff"
        opacity="0.85"
      />
      {box(x + m, x + w * 0.17)}
      {box(x + w * 0.83, x + w - m)}
    </g>
  );
}

/** Tribün: sahaya doğru alçalan basamaklar. `side`: hangi kenarda. */
function Stand({
  side,
  size,
  steps,
  rise,
  roof,
}: {
  side: "back-l" | "back-r" | "front-l" | "front-r";
  /** Sahanın yarı boyları. */
  size: { w: number; d: number };
  steps: number;
  rise: number;
  roof: boolean;
}) {
  const { w, d } = size;
  const step = 6;
  const back = side.startsWith("back");
  const rows = Array.from({ length: steps }, (_, i) => (back ? steps - 1 - i : i));
  const boxOf = (i: number) => {
    const off = 3 + i * step;
    return {
      "back-r": { x: -w, y: -d - off - step, w: w * 2, d: step },
      "back-l": { x: -w - off - step, y: -d, w: step, d: d * 2 },
      "front-l": { x: -w, y: d + off, w: w * 2, d: step },
      "front-r": { x: w + off, y: -d, w: step, d: d * 2 },
    }[side];
  };
  const last = boxOf(steps - 1);
  return (
    <g>
      {rows.map((i) => (
        <Box
          key={i}
          {...boxOf(i)}
          h={(i + 1) * rise}
          tone={i % 2 ? BLUE : { ...BLUE, top: "#c9defc" }}
        />
      ))}
      {roof && back && (
        <Box
          {...(side === "back-r"
            ? { x: last.x, y: last.y, w: last.w, d: step * steps * 0.8 }
            : { x: last.x, y: last.y, w: step * steps * 0.8, d: last.d })}
          z={steps * rise + 9}
          h={2.5}
          tone={CONCRETE}
        />
      )}
    </g>
  );
}

function Floodlight({ x, y, h }: { x: number; y: number; h: number }) {
  const [px, py] = project([x, y, 0]).split(",").map(Number) as [number, number];
  return (
    <g>
      <line x1={px} x2={px} y1={py} y2={py - h} stroke="#c6d0de" strokeWidth="2.2" />
      <circle cx={px} cy={py - h - 2} r="13" fill="#fff4bf" opacity="0.28" />
      <rect x={px - 8} y={py - h - 6} width="16" height="8" rx="1.5" fill="#fff7d6" />
    </g>
  );
}

function StadiumBuilding({ level }: { level: number }) {
  const size = { w: 62, d: 42 };
  const steps = [2, 3, 4, 5, 6][level - 1] ?? 2;
  const rise = [4, 4.5, 5, 5.5, 6][level - 1] ?? 4;
  const pad = 14 + steps * 6;
  const plaza: Pt[] = [
    [-size.w - pad, -size.d - pad, 0],
    [size.w + pad, -size.d - pad, 0],
    [size.w + pad, size.d + pad, 0],
    [-size.w - pad, size.d + pad, 0],
  ];
  const far = steps * 6 + 8;
  const lightH = 34 + level * 2;
  const stand = { size, steps, rise, roof: level >= 3 };
  return (
    <g>
      <Face p={plaza} fill="#6d7788" />
      <Face p={plaza} fill="#0b1220" opacity={0.15} />
      <Floodlight x={-size.w - far} y={-size.d - far} h={lightH} />
      <Stand side="back-r" {...stand} />
      {level >= 2 && <Stand side="back-l" {...stand} />}
      <Pitch x={-size.w} y={-size.d} w={size.w * 2} d={size.d * 2} />
      {/* Öndeki tribünler alçak: saha görünsün. */}
      {level >= 3 && <Stand side="front-r" {...stand} steps={Math.max(2, steps - 2)} rise={3} />}
      {level >= 4 && <Stand side="front-l" {...stand} steps={Math.max(2, steps - 3)} rise={3} />}
      <Floodlight x={size.w + far} y={-size.d - far + 6} h={lightH} />
      <Floodlight x={-size.w - far + 6} y={size.d + far} h={lightH} />
    </g>
  );
}

function AcademyBuilding({ level }: { level: number }) {
  const floors = [1, 2, 2, 3, 4][level - 1] ?? 1;
  const w = 42 + level * 5;
  const h = floors * 14;
  return (
    <g>
      <Face
        p={[
          [-58, -44, 0],
          [54, -44, 0],
          [54, 54, 0],
          [-58, 54, 0],
        ]}
        fill="#2b7a3f"
      />
      <Box x={-w / 2} y={-42} w={w} d={28} h={h} tone={WARM} />
      <Windows x={-w / 2} y={-42} w={w} d={28} h={h} floors={floors} />
      {level >= 4 && <Box x={-w / 2 - 14} y={-36} w={14} d={20} h={h * 0.6} tone={CONCRETE} />}
      <Pitch x={-48} y={-6} w={90} d={50} />
    </g>
  );
}

function ScoutBuilding({ level }: { level: number }) {
  const floors = level + 1;
  const h = 14 + floors * 11;
  const [dx, dy] = project([4, 4, h]).split(",").map(Number) as [number, number];
  return (
    <g>
      <Face
        p={[
          [-44, -44, 0],
          [48, -44, 0],
          [48, 48, 0],
          [-44, 48, 0],
        ]}
        fill="#6d7788"
      />
      <Box x={-24} y={-24} w={48} d={48} h={h} tone={VIOLET} />
      <Windows x={-24} y={-24} w={48} d={48} h={h} floors={floors} />
      {/* Çatıdaki çanak anten: seviyeyle büyür. */}
      <line x1={dx} x2={dx} y1={dy} y2={dy - 12} stroke="#e8edf5" strokeWidth="2.5" />
      <ellipse
        cx={dx}
        cy={dy - 15 - level}
        rx={8 + level * 1.6}
        ry={6 + level * 1.1}
        fill="#f4f7fb"
        stroke="#8f9db3"
        strokeWidth="1.5"
        transform={`rotate(-28 ${dx} ${dy - 15})`}
      />
      <circle cx={dx + 6} cy={dy - 24 - level} r="2.4" fill="#ff5a5a" />
    </g>
  );
}

const BUILDINGS: Record<FacilityAnyKind, (p: { level: number }) => ReactNode> = {
  stadium: StadiumBuilding,
  academy: AcademyBuilding,
  scoutNetwork: ScoutBuilding,
};

function Crane() {
  return (
    <g stroke="#ffb02e" strokeWidth="3" fill="none" transform="translate(52 6)">
      <path d="M0 0V-92M-44 -84H30M0 -92L-44 -84M0 -92L30 -84" />
      <path d="M-34 -84V-52" strokeWidth="1.2" />
      <rect x="-39" y="-52" width="10" height="7" fill="#ffb02e" stroke="none" />
      <rect x="22" y="-84" width="9" height="11" fill="#8f9db3" stroke="none" />
    </g>
  );
}

function Tree({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      <ellipse cx={x + 3} cy={y + r} rx={r} ry={r * 0.4} fill="#0b2c17" opacity="0.45" />
      <rect x={x - 1} y={y + r * 0.4} width="2.4" height={r * 0.7} fill="#5b4326" />
      <circle cx={x} cy={y} r={r} fill="#2c8a43" />
      <circle cx={x - r * 0.3} cy={y - r * 0.35} r={r * 0.6} fill="#46b061" />
    </g>
  );
}

const TREES = [
  [24, 40, 9],
  [44, 58, 7],
  [18, 92, 8],
  [364, 36, 9],
  [346, 60, 7],
  [372, 98, 8],
  [30, 196, 9],
  [52, 214, 7],
  [356, 190, 9],
  [334, 216, 7],
  [170, 330, 7],
  [220, 336, 8],
  [172, 392, 8],
  [222, 398, 7],
  [12, 268, 8],
  [380, 264, 8],
] as const;
