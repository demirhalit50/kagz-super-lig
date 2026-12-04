import { MASCOT_ANIMAL_EMOJI, MASCOT_ANIMAL_LABELS, type MascotAnimal } from "@kagz/shared";
import type { Club, Mascot } from "@kagz/shared";
import { cn } from "@/lib/utils";

/**
 * Şablon maskot (GAME_DESIGN › Kulüp maskotu ve sloganı): hayvanın emojisi, kulübün ana renginde,
 * ikinci renk kenarlı yuvarlak bir rozetin içinde. Boyut `className` ile verilir (ör. `size-14`);
 * emoji rozetin yaklaşık %60'ı kadardır.
 */
export function MascotTemplateView({
  animal,
  primary,
  secondary,
  className,
  title,
}: {
  animal: MascotAnimal;
  primary: string;
  secondary: string;
  className?: string;
  title?: string;
}) {
  return (
    <span
      role="img"
      aria-label={title ?? MASCOT_ANIMAL_LABELS[animal]}
      className={cn(
        "inline-flex aspect-square items-center justify-center rounded-full border-[3px] @container leading-none",
        className,
      )}
      style={{ background: primary, borderColor: secondary }}
    >
      <span aria-hidden className="text-[60cqw]">
        {MASCOT_ANIMAL_EMOJI[animal]}
      </span>
    </span>
  );
}

/** Kulübün maskotu: şablon ya da yüklenen görsel. */
export function MascotView({
  mascot,
  club,
  className,
  title,
}: {
  mascot: Mascot;
  club: Pick<Club, "primaryColor" | "secondaryColor">;
  className?: string;
  title?: string;
}) {
  const label = title ?? (mascot.name ? `Maskot: ${mascot.name}` : "Maskot");
  if (mascot.kind === "image") {
    return (
      <img
        src={mascot.url}
        alt={label}
        className={cn("aspect-square object-contain", className)}
        loading="lazy"
      />
    );
  }
  return (
    <MascotTemplateView
      animal={mascot.animal}
      primary={club.primaryColor}
      secondary={club.secondaryColor}
      className={className}
      title={label}
    />
  );
}
