import { useEffect, useRef, useState } from "react";
import { formationOf } from "./formation-of";
import type { Side, Formation } from "@kagz/shared";
import type { OpeningData } from "./MatchOpening";
import { withUploadedImages } from "./worn-kits";

export const TALK_MS = 5000;
const lines = {
  home: ["Topu kaybedince birlikte basıyoruz.", "Birimiz çıkarsa diğeri arkasını kapatsın."],
  away: ["Baskı gelince başını kaldır.", "Ters kanadı gör, boşluğa koş!"],
};
export function LockerTalk({
  data,
  side,
  paused,
  layout,
}: {
  layout: (formation: Formation) => Map<number, { left: string; top: string }>;
  data: OpeningData;
  side: Side;
  paused: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pause = useRef(paused);
  const [line, setLine] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    pause.current = paused;
  }, [paused]);
  const { home, away, kits, lineups } = data;
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let ended = false,
      raf = 0,
      elapsed = 0,
      previous = performance.now(),
      last = -1;
    let scene: ReturnType<typeof import("./locker").lockerRoom> | undefined;
    const fail = () => {
      if (!ended) {
        setReady(false);
        scene?.dispose();
        scene = undefined;
      }
    };
    const tick = (now: number) => {
      if (ended) return;
      if (!pause.current) elapsed += Math.max(0, now - previous);
      previous = now;
      const frame = Math.floor(elapsed * 0.03);
      if (frame !== last) {
        if (last < 0 || Math.floor(last / 75) !== Math.floor(frame / 75))
          setLine(frame >= 75 ? 1 : 0);
        last = frame;
        if (scene && el.clientWidth && el.clientHeight) {
          const scale = Math.min(
            1.4,
            devicePixelRatio || 1,
            1280 / el.clientWidth,
            850 / el.clientHeight,
          );
          try {
            scene.draw(
              elapsed / 1000,
              Math.round(el.clientWidth * scale),
              Math.round(el.clientHeight * scale),
            );
            setReady(true);
          } catch {
            fail();
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    el.addEventListener("webglcontextlost", fail);
    async function open() {
      if (
        typeof WebGL2RenderingContext === "undefined" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        fail();
        return;
      }
      const [{ lockerRoom }, { loadGoalAssets }, { fromDesign, kitCrestOf }, { prepareKits }] =
        await Promise.all([
          import("./locker"),
          import("../goal3d/assets"),
          import("../goal3d/kit"),
          import("../goal3d/kit-ready"),
        ]);
      if (ended) return;
      const club = (s: Side) => (s === "home" ? home : away);
      const dress = (s: Side) => {
        const crest = kitCrestOf(club(s));
        return {
          ...(kits
            ? fromDesign(withUploadedImages(kits[s], club(s)))
            : {
                primary: club(s).primaryColor,
                secondary: club(s).secondaryColor,
                numberColor: "#ffffff",
              }),
          ...(crest ? { crest } : {}),
        };
      };
      const colors = { home: dress("home"), away: dress("away") };
      const [assets] = await Promise.all([
        loadGoalAssets(false),
        prepareKits([colors.home, colors.away], true),
      ]);
      if (ended || !el) return;
      if (!assets.player) {
        fail();
        return;
      }
      const formation = formationOf([...lineups[side]].sort((a, b) => a.slot - b.slot));
      scene = lockerRoom(
        el,
        assets.player,
        colors,
        lineups,
        side,
        club(side).name,
        formation ? layout(formation) : new Map(),
      );
    }
    void open().catch(fail);
    return () => {
      ended = true;
      cancelAnimationFrame(raf);
      el.removeEventListener("webglcontextlost", fail);
      scene?.dispose();
    };
  }, [home, away, kits, lineups, side, layout]);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "linear-gradient(140deg,#0e233b,#05121c)",
      }}
    >
      <canvas
        ref={canvas}
        aria-label={data[side].name + " soyunma odası"}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          visibility: ready ? "visible" : "hidden",
        }}
      />
      {!ready && (
        <div
          style={{
            position: "absolute",
            inset: "12% 7% 32%",
            display: "grid",
            alignContent: "center",
            textAlign: "center",
            gap: "2cqh",
          }}
        >
          <strong>{data[side].name}</strong>
          <div style={{ fontSize: "clamp(10px,2.7cqh,22px)" }}>
            {lineups[side].map((p) => [p.shirtNumber, p.name].join(" ")).join("  ·  ")}
          </div>
        </div>
      )}
      <div
        style={{
          position: "absolute",
          inset: "auto 0 0",
          textAlign: "center",
          padding: "6cqh 2cqw 3cqh",
          background: "linear-gradient(transparent,#031022ed 50%)",
        }}
      >
        <div style={{ fontWeight: 700, color: "#82f5d3", fontSize: "clamp(10px,2.3cqh,19px)" }}>
          {data[side].name} · Teknik direktör{data.probable?.[side] ? " · Muhtemel 11" : ""}
        </div>
        <strong role="status" style={{ fontSize: "clamp(13px,min(4.2cqh,4cqw),34px)" }}>
          {lines[side][line]}
        </strong>
      </div>
    </div>
  );
}
