import { useEffect, useRef, useState } from "react";
import { formatKickoff } from "@/lib/format";
import type { OpeningData } from "./MatchOpening";

import { ARRIVAL_MS } from "./arrival-time";
export function ArrivalScreen({
  data,
  paused,
  skip,
}: {
  data: OpeningData;
  paused: boolean;
  skip: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pause = useRef(paused),
    next = useRef(skip);
  const [away, setAway] = useState(false);
  useEffect(() => {
    pause.current = paused;
    next.current = skip;
  }, [paused, skip]);
  const { home, away: visitor } = data;
  const a = home.primaryColor,
    b = home.secondaryColor,
    c = visitor.primaryColor,
    d = visitor.secondaryColor;
  const h = home.name,
    v = visitor.name,
    stadium = home.stadiumName ?? "";
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let ended = false,
      id = 0,
      elapsed = 0,
      prev = performance.now(),
      last = -1;
    let view: ReturnType<typeof import("./arrival").createArrival> | undefined;
    const fail = () => {
      if (!ended) {
        ended = true;
        cancelAnimationFrame(id);
        next.current();
      }
    };
    el.addEventListener("webglcontextlost", fail);
    const draw = (now: number) => {
      if (ended) return;
      if (!pause.current) elapsed += Math.max(0, now - prev);
      prev = now;
      const frame = Math.floor((elapsed * 30) / 1000);
      if (view && frame !== last) {
        try {
          last = frame;
          const scale = Math.min(
            1.5,
            window.devicePixelRatio || 1,
            1440 / Math.max(el.clientWidth, 1),
          );
          view.draw(
            elapsed,
            Math.round(el.clientWidth * scale),
            Math.round(el.clientHeight * scale),
          );
          setAway(elapsed >= ARRIVAL_MS / 2);
        } catch {
          fail();
          return;
        }
      }
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    void import("./arrival")
      .then(({ createArrival }) => {
        if (!ended)
          view = createArrival(
            el,
            { name: h, primaryColor: a, secondaryColor: b },
            { name: v, primaryColor: c, secondaryColor: d },
            stadium,
          );
      })
      .catch(fail);
    return () => {
      ended = true;
      cancelAnimationFrame(id);
      el.removeEventListener("webglcontextlost", fail);
      view?.dispose();
    };
  }, [a, b, c, d, h, v, stadium]);
  const club = away ? visitor : home;
  return (
    <div style={{ position: "absolute", inset: 0, background: "#081626" }}>
      <canvas
        ref={ref}
        aria-label="Takım otobüsleri stadyuma geliyor"
        style={{ width: "100%", height: "100%", display: "block" }}
      />
      <div
        style={{
          position: "absolute",
          inset: "auto 0 0",
          display: "flex",
          alignItems: "end",
          justifyContent: "space-between",
          gap: 12,
          padding: "4cqh 3cqw 2cqh",
          background: "linear-gradient(transparent,#020916ed)",
        }}
      >
        <div
          style={{
            borderLeft: "0.6cqw solid " + club.primaryColor,
            paddingLeft: "1cqw",
            maxWidth: "60%",
          }}
        >
          <div style={{ fontSize: "clamp(10px,2cqh,17px)", color: "#85ffdb", letterSpacing: 1 }}>
            {away ? "DEPLASMAN" : "EV SAHİBİ"}
          </div>
          <strong
            style={{
              display: "block",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: "clamp(14px,4cqh,38px)",
            }}
          >
            {club.name}
          </strong>
        </div>
        <div style={{ textAlign: "right", fontSize: "clamp(10px,2.3cqh,18px)" }}>
          {stadium}
          <br />
          {formatKickoff(data.fixture.scheduledAt)}
        </div>
      </div>
    </div>
  );
}
