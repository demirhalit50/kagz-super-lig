import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * Ekranların tepesindeki stadyum fotoğrafı (oyunun kendi 3D sahnesinden, `public/scene`). Mavi
 * tonları grileştirilmiştir; kulübün rengi üstüne CSS ile biner, tek dosya her kulübe uyar. Süstür:
 * bulunduğu kutu `relative isolate` olmalı, yazılar üstünde kalır.
 */
export function ScenePhoto({
  photo,
  color,
  away,
  className,
}: {
  photo: "stadium" | "celebration";
  /** Kulübün rengi (`away` verilirse soldan ev sahibi, sağdan konuk). */
  color: string;
  away?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("scene-photo", away && "scene-photo-pair", className)}
      style={
        {
          "--scene": `url(/scene/${photo}.webp)`,
          // Geniş ekranda fotoğraf enine kesilir: sevinen oyuncular görünür kalsın.
          "--scene-y": photo === "celebration" ? "62%" : "0%",
          "--scene-color": color,
          "--scene-away": away ?? color,
        } as CSSProperties
      }
    />
  );
}
