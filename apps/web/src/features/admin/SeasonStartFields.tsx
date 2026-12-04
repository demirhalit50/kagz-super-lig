import type { SeasonPlan } from "@kagz/shared";
import { fieldClass } from "./ActionSheet";

/**
 * Yeni sezon formunda sezon numarası ve bot sayısı (GAME_DESIGN › Yeni sezonun numarası,
 * Eksikleri dolduran botlar; Halit kararı, 2026-12-04). Numara varsayılan olarak bir sonrakidir;
 * son sezonlar iptal edildiyse iptal edilen numaralar da seçilebilir. Bot sayısı varsayılan 0.
 */
export function SeasonStartFields({
  plan,
  season,
  onSeasonChange,
  bots,
  onBotsChange,
  twoLeagues,
}: {
  plan: SeasonPlan;
  season: number;
  onSeasonChange: (s: number) => void;
  bots: string;
  onBotsChange: (v: string) => void;
  twoLeagues: boolean;
}) {
  const options = seasonOptions(plan);
  const room = Math.max(0, plan.maxClubs - plan.clubCount);
  const reusing = season < plan.season;
  const last = plan.season - 1;
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        Sezon numarası
        <select
          className={fieldClass}
          value={season}
          disabled={options.length < 2}
          onChange={(e) => onSeasonChange(Number(e.target.value))}
        >
          {options.map((s) => (
            <option key={s} value={s}>
              {s}. sezon{s === plan.season ? " (sıradaki)" : " (iptal edilen yeniden)"}
            </option>
          ))}
        </select>
      </label>
      {reusing ? (
        <p role="alert" className="rounded-md bg-danger/10 p-2 text-sm">
          {season === last ? `${last}.` : `${season}–${last}.`} sezonun{" "}
          <strong>maçları, sonuçları, puan tablosu, kupası ve ödülleri silinir</strong>; yeni sezon{" "}
          {season}. sezon olarak baştan başlar. {last}. sezonun sezon sonu (yaşlanma, emeklilik,
          sözleşme bitişi) çalışmaz. Kadrolar, bütçeler, yapılan transferler ve oyuncu gelişimi
          kalır; sözleşmelerin kalan süresi değişmez.
        </p>
      ) : (
        options.length > 1 && (
          <p className="text-xs text-muted">
            Son sezon iptal edildi: istersen iptal edilen numarayla yeniden başlatabilirsin.
          </p>
        )
      )}
      <label className="flex flex-col gap-1 text-sm">
        Kaç bot eklensin?
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={room}
          className={fieldClass}
          value={twoLeagues ? "0" : bots}
          disabled={twoLeagues}
          onChange={(e) => onBotsChange(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted">
        {twoLeagues
          ? "İki ligle başlarken bot eklenmez."
          : `Ligde ${plan.clubCount} kulüp var (menajerli kulüpler ve mevcut botlar sezona girer); en fazla ${room} bot eklenebilir. Kulüp sayısı tekse her hafta bir takım bay geçer.`}
      </p>
    </>
  );
}

/** Seçilebilir sezon numaraları: iptal zincirinin başından sıradakine kadar. */
export function seasonOptions(plan: SeasonPlan): number[] {
  const from = plan.reusableFrom ?? plan.season;
  return Array.from({ length: plan.season - from + 1 }, (_, i) => from + i);
}

/** Bot kutusu geçerli mi (0 ile boş yer arasında tam sayı)? */
export function botsValid(plan: SeasonPlan, bots: string): boolean {
  const n = Number(bots);
  return /^\d+$/.test(bots) && n <= Math.max(0, plan.maxClubs - plan.clubCount);
}
