import { decorItemById, type DecorKind, type DecorItem } from "@kagz/shared";
import { paint } from "@/features/cosmetics/Look";
import { cn } from "@/lib/utils";

/** Gösterişli süslerin ekrandaki simgesi (3D'deki çizim Burak'ın `goal3d`'sinde). */
const SHOW_ICONS: Record<string, string> = {
  paperRoll: "🧻",
  balloons: "🎈",
  confetti: "🎊",
  smoke: "💨",
  flares: "🔥",
  choreo: "🏟️",
  fireworks: "🎆",
};

/**
 * Süsün küçük önizlemesi (2D): pankart 4:1 şerit, pano koyu tabela, LED kayan yazı, gösterişli
 * süs simgesi. `itemId` null: pano ve LED'de varsayılan görünüm.
 */
export function DecorSwatch({
  kind,
  itemId,
  text,
  imageUrl,
  className,
}: {
  kind: DecorKind;
  itemId: string | null;
  text?: string | null;
  imageUrl?: string | null;
  className?: string;
}) {
  const item: DecorItem | undefined = itemId ? decorItemById(itemId) : undefined;
  const colors = item?.colors ?? (kind === "led" ? ["#ef4444"] : ["#0c1a32", "#e5fbff"]);
  if (kind === "show") {
    return (
      <span
        className={cn(
          "flex h-12 w-full items-center justify-center rounded-md text-2xl",
          className,
        )}
        style={{ background: paint(colors) }}
        aria-hidden
      >
        {SHOW_ICONS[item?.motif ?? ""] ?? "✨"}
      </span>
    );
  }
  if (kind === "banner" && item?.motif === "image" && imageUrl) {
    return (
      <img
        src={imageUrl}
        alt="Özel pankart"
        className={cn("aspect-[4/1] w-full rounded-md object-cover", className)}
      />
    );
  }
  if (kind === "led") {
    return (
      <span
        className={cn(
          "flex h-10 w-full items-center overflow-hidden rounded-md bg-black px-2 font-mono text-sm font-bold whitespace-nowrap",
          className,
        )}
        style={{ color: colors[0] }}
      >
        <span className="motion-safe:animate-[decor-scroll_8s_linear_infinite]">
          {text || "LED yazı"}
        </span>
      </span>
    );
  }
  const [bg, fg] =
    kind === "board" ? [colors[0], colors[1] ?? "#ffffff"] : [paint(colors), undefined];
  return (
    <span
      className={cn(
        "flex w-full items-center justify-center overflow-hidden rounded-md px-2 text-center font-display font-bold uppercase",
        kind === "banner" ? "aspect-[4/1] text-sm" : "h-10 text-xs",
        className,
      )}
      style={{ background: bg, color: fg ?? contrastOf(colors[0]!) }}
    >
      <span className="line-clamp-2 [text-shadow:0_1px_2px_rgb(0_0_0/0.35)]">{text || " "}</span>
    </span>
  );
}

/** Zemin rengine göre okunur yazı rengi. */
function contrastOf(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? "#111827" : "#ffffff";
}
