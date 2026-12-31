import { createContext, useContext, useState } from "react";
import { capacity, fallbackSlot } from "./portrait-pool";

export const RosterPhotos = createContext<ReadonlyMap<string, number>>(new Map());

export function RosterPhoto({
  id,
  fallback,
  slot,
}: {
  id: string;
  fallback: string;
  slot?: number | null;
}) {
  const roster = useContext(RosterPhotos);
  const index = slot === null ? -1 : (slot ?? roster.get(id) ?? fallbackSlot(id));
  const sheet = Math.floor(index / 36) + 1;
  const cell = index % 36;
  const [failed, setFailed] = useState("");
  const url = `${import.meta.env.BASE_URL}3d/league-faces-v2-${sheet}.webp`;
  if (index < 0 || index >= capacity || failed === url) {
    return <span className="self-center">{fallback}</span>;
  }
  // Altıncı görselin satırları eşit değil. Kenarlardan iki piksel pay bırak.
  const rows =
    sheet === 6 ? [0, 219, 437, 652, 862, 1060, 1254] : [0, 208, 417, 626, 835, 1044, 1254];
  const row = Math.floor(cell / 6);
  const top = rows[row]! + 2;
  const height = rows[row + 1]! - top - 2;
  return (
    <span aria-hidden className="relative block aspect-square w-full shrink-0 overflow-hidden">
      <img
        src={url}
        alt=""
        draggable={false}
        onError={() => setFailed(url)}
        className="absolute max-w-none"
        style={{
          width: "600%",
          height: (1254 / height) * 100 + "%",
          left: -(cell % 6) * 100 + "%",
          top: (-top / height) * 100 + "%",
        }}
      />
    </span>
  );
}
