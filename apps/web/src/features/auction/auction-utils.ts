import { ApiRequestError, type Lot } from "@kagz/shared";
import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";

/** Hızlı teklif düğmeleri: en düşük, +%10 ve +%25 (10 bine yuvarlanır, en az en düşük teklif). */
export function quickBids(lot: Pick<Lot, "minNextBid">): { label: string; amount: number }[] {
  const min = lot.minNextBid;
  const up = (f: number) => Math.max(min, Math.ceil((min * f) / 10_000) * 10_000);
  return [
    { label: "En düşük", amount: min },
    { label: "+%10", amount: up(1.1) },
    { label: "+%25", amount: up(1.25) },
  ];
}

/** Teklif kutusundaki metni tam sayı euroya çevirir ("1.250.000", "1250000" → 1250000). */
export function parseAmount(text: string): number | null {
  const digits = text.replace(/[.\s€]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Teklif hatasını Türkçe cümleye çevirir. */
export function bidErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError) {
    const d = err.details as { minNextBid?: number } | undefined;
    switch (err.code) {
      case "bid_too_low":
        return d?.minNextBid
          ? `Teklif çok düşük; en az ${formatMoney(d.minNextBid)} olmalı.`
          : "Teklif çok düşük.";
      case "already_leading":
        return "En yüksek teklif zaten senin.";
      case "own_player":
        return "Kendi oyuncuna teklif veremezsin.";
      case "insufficient_funds":
        return "Kullanılabilir bütçen yetmiyor.";
      case "squad_full":
        return "Kadron dolu: kadro ve önde olduğun oyuncular 25'i geçemez.";
      case "wage_cap_exceeded":
        return "Bu oyuncunun maaşıyla maaş tavanını aşıyorsun.";
      case "auction_closed":
        return "Bu oyuncunun süresi doldu.";
      case "transfer_ban":
        return "Kredi borcun yüzünden transfer yasağın var: önce borcunu öde.";
      case "forbidden":
        return "Teklif vermek için bir kulübün olmalı.";
    }
  }
  return "Teklif verilemedi. Tekrar dene.";
}

/**
 * Sunucu saatine göre şimdiki an (her saniye güncellenir). `serverTime` yanıtın üretildiği an,
 * `receivedAt` yanıtın geldiği yerel an; aradaki fark saat kaymasını giderir.
 */
export function useServerNow(serverTime: string | undefined, receivedAt: number): number {
  const offset = serverTime ? Date.parse(serverTime) - receivedAt : 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now + offset;
}
