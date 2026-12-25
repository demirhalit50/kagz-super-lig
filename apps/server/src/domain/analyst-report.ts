import {
  FLANK_LABELS,
  TEAM_INSTRUCTION_REVEAL_ORDER,
  type Flank,
  type PlanRow,
  type Side,
  type Tactic,
  type TeamInstructions,
} from "@kagz/shared";

/**
 * Analist raporlarının saf hesapları (Halit kararı, 2026-12-06; GAME_DESIGN › Analist). Metinler
 * Türkçe; karşı taktik önerisi GAME_DESIGN › Taktik ve maç motoru › Taktiklerin birbirini kesmesi
 * tablosuna, maç sonu değerlendirmesi maçta sayılanlara göre. Sayılar `settings` › `analyst.*` içindedir.
 */

/** Rapor derinliği (1–3): özellik eşiklere (`analyst.reportLevels`) vardıkça artar. */
export function reportLevel(rating: number, from: readonly [number, number, number]): 1 | 2 | 3 {
  return rating >= from[2] ? 3 : rating >= from[1] ? 2 : 1;
}

/**
 * Olay bölgesinden (0–8, ev sahibinin hücum yönüne göre; `lane × 3 + üçte bir`, lane 0 ev
 * sahibinin solu) kulübün kendi hücum yönüne göre kanat.
 */
export function flankOf(zone: number, side: Side): Flank {
  const lane = Math.floor(zone / 3);
  const own = side === "home" ? lane : 2 - lane;
  return own === 0 ? "left" : own === 1 ? "center" : "right";
}

/** En sık kanat (eşitlikte sol, merkez, sağ sırası); liste boşsa null. */
export function mostCommonFlank(flanks: readonly Flank[]): Flank | null {
  let best: Flank | null = null;
  let count = 0;
  for (const f of ["left", "center", "right"] as const) {
    const n = flanks.filter((x) => x === f).length;
    if (n > count) {
      best = f;
      count = n;
    }
  }
  return best;
}

type Core = Pick<
  TeamInstructions,
  "mentality" | "pressing" | "defensiveLine" | "tempo" | "width" | "passingStyle"
>;

/**
 * Maç sonu raporunun 3. seviyesi. Lehe ve aleyhe yazılanlar seçilen ayardan değil, maçta sayılandan
 * gelir ("Planın tuttu mu?" satırları, `league/plan-review.ts`); rakibin taktiği kullanılmaz. Satır
 * yoksa (eski kayıt) yalnızca xG ve yorgunluk söylenir. Ağır yenilgide lehe bir şey yazılmaz.
 */
export function tacticReview(a: {
  rows: readonly Pick<PlanRow, "key" | "title" | "text" | "tone">[];
  /** Maçın bir bölümünde yoğun pres oynandı mı (canlı emirler dahil). */
  pressedHard: boolean;
  xgFor: number;
  xgAgainst: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Maçı %60 altında bitiren oyuncu sayısı. */
  tired: number;
  /** En çok gol yenen kanat. */
  concededFlank: Flank | null;
  /** Bu farkla ve üstüyle yenilgi ağırdır (`analyst.planReview.heavyLossGoals`). */
  heavyLossGoals: number;
}): { worked: string[]; didntWork: string[]; suggestion: string } {
  const heavyLoss = a.goalsAgainst - a.goalsFor >= a.heavyLossGoals;
  const said = (tone: PlanRow["tone"]) =>
    a.rows.filter((r) => r.tone === tone).map((r) => `${r.title}: ${r.text}`);
  const worked = heavyLoss ? [] : said("plus");
  const didntWork = said("minus");
  if (a.pressedHard && a.tired >= 2) {
    didntWork.push(`Yoğun preste ${a.tired} oyuncu maçı %60 kondisyonun altında bitirdi.`);
  }
  const xg = `xG ${a.xgFor.toFixed(1)} – ${a.xgAgainst.toFixed(1)}`;
  if (worked.length === 0 && a.xgFor > a.xgAgainst && !heavyLoss) {
    worked.push(`Pozisyon üretiminde üstündük (${xg}).`);
  }
  if (didntWork.length === 0 && (a.xgAgainst > a.xgFor || heavyLoss)) {
    didntWork.push(
      a.xgAgainst > a.xgFor
        ? `Rakip daha net pozisyon buldu (${xg}).`
        : `Pozisyonlar skora dönmedi (${xg}).`,
    );
  }

  const minus = a.rows.find((r) => r.tone === "minus");
  let suggestion: string;
  if (a.tired >= 2) {
    suggestion = a.pressedHard
      ? "Sıradaki maçta yorulan oyuncuları dinlendir ya da presi bir kademe düşür."
      : "Sıradaki maçta yorulan oyuncuları dinlendir.";
  } else if (a.goalsAgainst >= 2 && a.concededFlank) {
    suggestion = `Gollerin çoğu ${FLANK_LABELS[a.concededFlank]} tarafından geldi: o tarafı kapatacak bir düzen kur.`;
  } else if (a.goalsFor === 0 && a.xgFor < 1) {
    suggestion = "Pozisyon üretemedik: oyun anlayışını bir kademe hücuma çek.";
  } else if (minus) {
    suggestion = `${minus.title} ayarına bir daha bak: maçta en çok orada aksadık.`;
  } else if (a.goalsFor < a.goalsAgainst) {
    suggestion = "Sayılarda tek bir aksayan yer yok; tek maça bakıp her şeyi değiştirme.";
  } else {
    suggestion = "Belirgin bir aksama görünmedi; aynı düzenle devam edilebilir.";
  }
  return { worked, didntWork, suggestion };
}

/** Rakip raporunun 3. seviyesi: rakibin son maçlardaki talimatlarına göre karşı taktik önerisi. */
export function counterSuggestion(opponent: Core | null, weakFlank: Flank | null): string {
  if (opponent) {
    if (opponent.defensiveLine >= 4) {
      return "Rakip yüksek hat oynuyor: hızlı forvetlerle savunma arkasına uzun top öner.";
    }
    if (opponent.pressing >= 4) {
      return "Rakip yoğun pres yapıyor: uzun pasla presi atla; 60. dakikadan sonra yorulur.";
    }
    if (opponent.mentality >= 4) {
      return "Rakip hücumcu oynuyor: derin blok kurup kontraya çık.";
    }
    if (opponent.width <= 2) {
      return "Rakip dar savunuyor: geniş oyun ve ortalarla kanatları kullan.";
    }
  }
  if (weakFlank) {
    return `Rakip en çok ${FLANK_LABELS[weakFlank]} tarafından gol yiyor: hücumu o tarafa yönlendir.`;
  }
  return "Rakip dengeli oynuyor: sabırlı, kısa paslı oyunla boşluk ara.";
}

/** Son maçlardaki talimatların ortalaması (yuvarlanmış); liste boşsa null. */
export function averageInstructions(list: readonly Core[]): Core | null {
  if (list.length === 0) return null;
  const avg = (k: keyof Core) => Math.round(list.reduce((s, x) => s + x[k], 0) / list.length);
  return {
    mentality: avg("mentality"),
    pressing: avg("pressing"),
    defensiveLine: avg("defensiveLine"),
    tempo: avg("tempo"),
    width: avg("width"),
    passingStyle: avg("passingStyle"),
  };
}

/**
 * Gözlem eşiklerine göre rakibin taktiğinden (maç öncesi: o an kayıtlı taktik; maç içinde: o an
 * geçerli taktik, `live/scout.ts`) açılan bilgiler: her `perInstruction`
 * puanda bir takım talimatı (`TEAM_INSTRUCTION_REVEAL_ORDER` sırasıyla), rol eşiklerinde kaleci
 * dışındaki ilk 11'den yuva sırasıyla o kadar oyuncunun rolü. `hiddenLeft` = 6 + 10 − görünen.
 */
export function revealTactic(
  tactic: Pick<Tactic, "instructions" | "lineup"> | null,
  observation: number,
  rules: { perInstruction: number; roles: readonly { from: number; count: number }[] },
) {
  if (!tactic) return { instructions: {}, roles: [], hiddenLeft: 0 };
  const instructionCount = Math.min(
    TEAM_INSTRUCTION_REVEAL_ORDER.length,
    Math.floor(observation / rules.perInstruction),
  );
  const roleCount = Math.max(
    0,
    ...rules.roles.filter((r) => observation >= r.from).map((r) => r.count),
  );
  const instructions: Partial<TeamInstructions> = {};
  for (const key of TEAM_INSTRUCTION_REVEAL_ORDER.slice(0, instructionCount)) {
    (instructions as Record<string, unknown>)[key] = tactic.instructions[key];
  }
  const outfield = [...tactic.lineup].filter((s) => s.slot !== 0).sort((a, b) => a.slot - b.slot);
  const roles = outfield.slice(0, roleCount).map((s) => ({ playerId: s.playerId, role: s.role }));
  const total = TEAM_INSTRUCTION_REVEAL_ORDER.length + 10;
  return { instructions, roles, hiddenLeft: Math.max(0, total - instructionCount - roles.length) };
}

/**
 * Kayıtlı taktik rakibin stiline (son maçlarındaki talimatlar) karşı taktik tablosuna göre doğru
 * bir karşı taktik mi (GAME_DESIGN › Analist › Maça küçük etki; öneri `counterSuggestion` ile aynı
 * kurallar): yüksek hatta ya da yoğun prese uzun top, hücumcu rakibe derin blok, dar savunana
 * geniş oyun.
 */
export function isCounterTactic(own: Core, opponent: Core): boolean {
  if ((opponent.defensiveLine >= 4 || opponent.pressing >= 4) && own.passingStyle >= 4) return true;
  if (opponent.mentality >= 4 && own.defensiveLine <= 2 && own.mentality <= 2) return true;
  if (opponent.width <= 2 && own.width >= 4) return true;
  return false;
}
