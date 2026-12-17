import { useEffect, useRef, useState } from "react";
import { prefersCalm } from "@/lib/motion";

/**
 * Değişen sayı eski değerinden yenisine sayarak gider (bütçe, bloke): para harcanınca rakamın
 * birden değişmesi yerine azaldığı görülür (arayüz incelemesi, madde 12). İlk görünüşte sayma
 * yoktur; "hareketi azalt" açıkken de yoktur. Ekran okuyucu yalnızca son değeri duyar.
 */
export function AnimatedNumber({
  value,
  format = String,
  durationMs = 700,
  className,
}: {
  value: number;
  /** Gösterilecek yazı (ör. `formatMoney`). Ara değerler tam sayıya yuvarlanır. */
  format?: (value: number) => string;
  durationMs?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    const start = current.current;
    if (start === value) return;
    if (prefersCalm()) {
      current.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - began) / durationMs);
      const eased = 1 - (1 - k) ** 3;
      current.current = k === 1 ? value : Math.round(start + (value - start) * eased);
      setShown(current.current);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);

  const text = format(shown);
  const final = format(value);
  // Dururken yalnızca yazı: çevresindeki öğenin (ör. `dd`) içeriği sayı olmadan öncekiyle aynı.
  const body =
    text === final ? (
      final
    ) : (
      <>
        <span aria-hidden="true">{text}</span>
        <span className="sr-only">{final}</span>
      </>
    );
  return className ? <span className={className}>{body}</span> : <>{body}</>;
}
