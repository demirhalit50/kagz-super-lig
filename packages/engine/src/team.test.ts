import { describe, expect, it } from "vitest";
import { Rng } from "./rng";
import { buildTeam, defendSpot, pickDefender, pickInterceptor } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import { BANDS, LANES, zoneCenter, zoneDistanceSq, zoneKey, type Zone } from "./zones";

/**
 * Yola çıkmış topu alan savunmacı, topun geldiği yere en yakın duranlardan seçilir (motor 0.50.0;
 * Halit kararı: "topu kesmek belli bir mantık üstüne kurulu, en yakın olan seçilmeli"). Önceden
 * yalnızca müdahale ağırlığıyla kura çekiliyordu: bölgeye 15 m'den uzak duranların toplam payı
 * %30–75'ti. İkili mücadeleye girenin seçimi (`pickDefender`) değişmedi.
 */
describe("topu kesen oyuncu: topun geldiği bölgeye en yakın duranlar", () => {
  const [A] = makeBalancedTeams("yakın", 2);
  const team = buildTeam(A!, "home");
  const PICKS = 4000;

  /** `zone`'a gelen topu (top `ballZone`'dayken) kimin kazandığı ve o anda bölgeye uzaklığı (m). */
  function sample(zone: Zone, ballZone: Zone) {
    const rng = new Rng(`yakın:${zoneKey(zone)}:${zoneKey(ballZone)}`);
    const share = new Array<number>(11).fill(0);
    for (let i = 0; i < PICKS; i++) {
      share[pickInterceptor(team, zone, rng, ballZone)]! += 1 / PICKS;
    }
    const away = share.map((_, slot) =>
      Math.sqrt(zoneDistanceSq(zone, ...defendSpot(team, slot, ...zoneCenter(ballZone)))),
    );
    const raw = team.defendWeights[zoneKey(zone)]!;
    const total = raw.reduce((sum, w) => sum + w, 0);
    const sum = (values: readonly number[], test: (metres: number) => boolean) =>
      values.reduce((acc, v, slot) => acc + (test(away[slot]!) ? v : 0), 0);
    return {
      near: sum(share, (m) => m <= 5),
      far: sum(share, (m) => m > 15),
      /** Yalnızca müdahale ağırlığıyla (eski kura) uzak duranların payı. */
      rawFar: sum(raw, (m) => m > 15) / total,
    };
  }

  it("orta sahadan sol kanada atılan pası çoğunlukla orada duran bek keser", () => {
    expect(A!.tactic.formation).toBe("4-4-2");
    const s = sample({ band: 1, lane: 0 }, { band: 2, lane: 1 });
    expect(s.rawFar).toBeGreaterThan(0.25);
    expect(s.near).toBeGreaterThan(0.7);
    expect(s.far).toBeLessThan(0.02);
  });

  it("uzaktan ceza sahası önüne atılan topu stoperler alır, henüz geri dönmemiş orta saha değil", () => {
    const s = sample({ band: 1, lane: 1 }, { band: 3, lane: 2 });
    expect(s.rawFar).toBeGreaterThan(0.6);
    expect(s.near).toBeGreaterThan(0.9);
    expect(s.far).toBeLessThan(0.05);
  });

  it("rakip yarı sahada çekilen şutu oradaki forvet engeller", () => {
    const s = sample({ band: 3, lane: 2 }, { band: 3, lane: 2 });
    expect(s.near).toBeGreaterThan(0.9);
    expect(s.far).toBeLessThan(0.05);
  });

  it("her bölgede sahadaki bir saha oyuncusu seçilir (yakında kimse olmasa da)", () => {
    const rng = new Rng("yakın:hepsi");
    for (const band of BANDS) {
      for (const lane of LANES) {
        for (const from of BANDS) {
          for (const side of LANES) {
            const slot = pickInterceptor(team, { band, lane }, rng, { band: from, lane: side });
            expect(slot).toBeGreaterThanOrEqual(1);
            expect(slot).toBeLessThanOrEqual(10);
          }
        }
      }
    }
  });

  it("topun çıktığı bölge verilmezse top zaten o bölgededir", () => {
    const zone: Zone = { band: 2, lane: 1 };
    const a = new Rng("yakın:aynı");
    const b = new Rng("yakın:aynı");
    for (let i = 0; i < 200; i++) {
      expect(pickInterceptor(team, zone, a)).toBe(pickInterceptor(team, zone, b, zone));
    }
  });

  it("ikili mücadeleye giren oyuncu yalnızca müdahale ağırlığıyla seçilir (yakınlık yok)", () => {
    // Diziliş savunma hattını topun gerisinde tutar: yakınlıkla, kendi yarı sahasındaki top
    // kapmaların çoğu orta sahaya kayıyordu (defans payı %25 → %8). Seçim eskisi gibi kalır.
    const zone: Zone = { band: 1, lane: 1 };
    const raw = team.defendWeights[zoneKey(zone)]!;
    const total = raw.reduce((sum, w) => sum + w, 0);
    const rng = new Rng("yakın:ikili");
    const share = new Array<number>(11).fill(0);
    for (let i = 0; i < PICKS; i++) share[pickDefender(team, zone, rng)]! += 1 / PICKS;
    share.forEach((v, slot) => expect(Math.abs(v - raw[slot]! / total)).toBeLessThan(0.03));
  });
});
