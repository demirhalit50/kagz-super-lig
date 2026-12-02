import type { KitPattern } from "@kagz/shared";
import { useId } from "react";
import { cn } from "@/lib/utils";

/** Forma deseni: gövdenin içine çizilen ikinci renk şekilleri (24×24 görünüm alanı). */
function PatternShapes({ pattern, color }: { pattern: KitPattern; color: string }) {
  switch (pattern) {
    case "verticalStripes":
      return (
        <g fill={color}>
          {[5, 9.5, 14, 18.5].map((x) => (
            <rect key={x} x={x} y={0} width={2.2} height={24} />
          ))}
        </g>
      );
    case "horizontalStripes":
      return (
        <g fill={color}>
          {[6, 10.5, 15, 19.5].map((y) => (
            <rect key={y} x={0} y={y} width={24} height={2.2} />
          ))}
        </g>
      );
    case "halves":
      return <rect x={12} y={0} width={12} height={24} fill={color} />;
    case "sash":
      return <polygon points="4,4 9,4 22,22 17,22" fill={color} />;
    case "chestBand":
      return <rect x={0} y={9} width={24} height={4} fill={color} />;
    default:
      return null;
  }
}

/** Forma gövdesi: kısa kollu tişört silueti. */
const SHIRT =
  "M8 2.5 L4 4.5 L1.5 9 L5 10.8 L6 9.2 L6 21.5 L18 21.5 L18 9.2 L19 10.8 L22.5 9 L20 4.5 L16 2.5 C15 4.2 13.6 5 12 5 C10.4 5 9 4.2 8 2.5 Z";

/** Kulüp forması: ana renk zemin, ikinci renk desen ve yaka. */
export function Kit({
  primary,
  secondary,
  pattern = "plain",
  className,
  title,
}: {
  primary: string;
  secondary: string;
  pattern?: KitPattern;
  className?: string;
  /** Erişilebilir ad; verilmezse süs sayılır. */
  title?: string;
}) {
  const clip = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-12", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <clipPath id={clip}>
          <path d={SHIRT} />
        </clipPath>
      </defs>
      <path d={SHIRT} fill={primary} />
      <g clipPath={`url(#${clip})`}>
        <PatternShapes pattern={pattern} color={secondary} />
      </g>
      <path
        d="M8 2.5 C9 4.2 10.4 5 12 5 C13.6 5 15 4.2 16 2.5"
        fill="none"
        stroke={secondary}
        strokeWidth={1.2}
      />
      <path d={SHIRT} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.6} />
    </svg>
  );
}
