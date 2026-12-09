import { cn } from "@/lib/utils";

/**
 * KAGZ Süper Lig markası (Halit seçimi, 2026-12-02: "A · saha topu"). Amblem: orta saha çizgisi,
 * santra çemberi ve turuncu santra noktası. Favicon ve PWA ikonları `public/` altında aynı çizimden.
 */
export const BRAND = {
  blue: "#4C9AFF",
  orange: "#FF9F43",
  ink: "#E8EEF4",
  surface: "#17202A",
} as const;

/** Yalnızca amblem; verilen `title` erişilebilir ad olur, yoksa süs sayılır. */
export function Emblem({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("size-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <circle cx="32" cy="32" r="27" fill={BRAND.surface} stroke={BRAND.blue} strokeWidth="5" />
      <line x1="32" y1="7" x2="32" y2="57" stroke={BRAND.blue} strokeWidth="4" />
      <circle cx="32" cy="32" r="9" fill="none" stroke={BRAND.ink} strokeWidth="3.5" />
      <circle cx="32" cy="32" r="3.6" fill={BRAND.orange} />
    </svg>
  );
}

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display font-bold tracking-tight", className)}>
      KAGZ <span className="text-home">SÜPER LİG</span>
    </span>
  );
}

/** KAGZ'nin açılımı (Halit, 2026-12-04). */
export const KAGZ_FULL_NAME = "Küçük Ağazade Süper Lig";

/**
 * Yatay logo: amblem + "KAGZ SÜPER LİG". Ekran okuyucu "KAGZ Süper Lig" okur. `wordmarkClassName`
 * yazıyı dar ekranda gizlemek için (telefon başlığında simgelere yer kalsın diye).
 */
export function LogoHorizontal({
  className,
  wordmarkClassName,
}: {
  className?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Emblem className="size-7" />
      <Wordmark className={cn("text-base whitespace-nowrap md:text-lg", wordmarkClassName)} />
    </span>
  );
}

/** Dikey logo: üstte amblem, altta yazı (giriş ekranı gibi ortalanmış yerler için). */
export function LogoStacked({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex flex-col items-center gap-2", className)}>
      <Emblem className="size-16" />
      <Wordmark className="text-2xl" />
    </span>
  );
}
