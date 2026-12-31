import { createContext, useContext, useState } from "react";

export const RosterPhotos = createContext<ReadonlyMap<string, number>>(new Map());

export function RosterPhoto({ id, fallback }: { id: string; fallback: string }) {
  const slot = useContext(RosterPhotos).get(id) ?? 0;
  const cell = slot % 25;
  const file = slot < 25 ? "selected" : "extra";
  const [failed, setFailed] = useState("");
  const url = `${import.meta.env.BASE_URL}3d/roster-${file}-v1.webp`;
  if (failed === url) return <span className="self-center">{fallback}</span>;
  return (
    <span aria-hidden className="relative block aspect-square w-full shrink-0 overflow-hidden">
      <img
        src={url}
        alt=""
        draggable={false}
        onError={() => setFailed(url)}
        className="absolute max-w-none"
        style={{
          width: "500%",
          height: "500%",
          left: -(cell % 5) * 100 + "%",
          top: -Math.floor(cell / 5) * 100 + "%",
        }}
      />
    </span>
  );
}
