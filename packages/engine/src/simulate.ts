import type {
  BenchEntry,
  LineupEntry,
  LiveTacticOrder,
  MatchEvent,
  PositionFrame,
  Side,
} from "@kagz/shared";
import { kickoff, manageSubstitutions, step, updateScenarios } from "./actions";
import {
  createContext,
  emit,
  eventMinute,
  HALF_TIME_ORDER_MINUTE,
  keyframe,
  recordBoxWeights,
  recordCondition,
  tickMinutes,
} from "./context";
import { beginDecision, endDecision } from "./decision-log";
import { LiveOrderQueue } from "./live-orders";
import { beyond, type Review } from "./tactical-lab";
import { MODEL } from "./model";
import { penaltyShootout } from "./shootout";
import { movementSteps, simulateMovement } from "./movement";
import { computeRatings, findAssists } from "./ratings";
import { cyrb128 } from "./rng";
import { noteTactic } from "./tactic-log";
import {
  buildTeam,
  finalCondition,
  refreshTeam,
  resolveMarking,
  setMatchLevel,
  type TeamState,
} from "./team";
import {
  DEFAULT_ENGINE_CONFIG,
  ENGINE_VERSION,
  type EngineConfig,
  type EngineTeam,
  type MatchResult,
} from "./types";

export { PITCH_L, PITCH_W } from "./positions";

/**
 * Maç motoru (Faz 1).
 *
 * Model: top her an bir takımda ve o takımın hücum yönüne göre 5 bant × 3 koridorluk bir bölgede
 * (`zones.ts`). Her adımda topa sahip oyuncu için bir aksiyon (pas, uzun top, çalım, orta, şut)
 * seçilir (`selector.ts`); aksiyonun sonucu (`actions.ts`) oyuncu özellikleri, takım talimatları
 * ve rollerin olasılık çarpanlarıyla (`modifiers.ts`, katsayılar `model.ts`) belirlenir.
 *
 * Kurallar:
 * - Tüm rastgelelik seed'li `rng` (olaylar) ve `vis` / `seedHash` (görsel) üzerinden gelir.
 * - Oyunculara yuva indeksiyle erişilir; id/isim yalnızca çıktıya yazılır (adalet).
 * - Sonucu etkileyen hesaplarda yalnızca dört işlem kullanılır (platformlar arası birebir aynı).
 *
 * `orders`: canlı taktik değişiklikleri (`live-orders.ts`). Emrin dakikasından önceki her şey
 * emirsiz maçla birebir aynıdır.
 */
export function simulateMatch(
  homeInput: EngineTeam,
  awayInput: EngineTeam,
  seed: string,
  configOverrides: Partial<EngineConfig> = {},
  orders: readonly LiveTacticOrder[] = [],
): MatchResult {
  if (configOverrides.tacticalMovement)
    return simulateTacticalMatch(homeInput, awayInput, seed, configOverrides, orders);
  return run(homeInput, awayInput, seed, configOverrides, orders);
}

// Pas anındaki ara değer kararı değiştirirse o
// pasın sonrasını aynı tohumla yeniden oynat. Sonraki kararları asla taşıma.
export function simulateTacticalMatch(
  home: EngineTeam,
  away: EngineTeam,
  seed: string,
  config: Partial<EngineConfig> = {},
  orders: readonly LiveTacticOrder[] = [],
): MatchResult {
  const calls = new Set<number>(),
    skipped = new Set<number>(),
    recycle = new Set<number>();
  for (let attempt = 0; attempt < 160; attempt++) {
    const review: Review = { calls, recycle, probes: [], skipped };
    let reset = false;
    let seq = -1;
    const restart = Symbol("new offside decision");
    let ptr = 0;
    const inspect = (n: number, f: PositionFrame) => {
      const p = review.probes[ptr];
      if (!p || p.seq !== n) return;
      ptr++;
      if (!skipped.has(n) && calls.has(n) !== beyond(f, p.side, p.slot, p.absent)) {
        // Açıkça erken çıkmış koşucuya topu göndermek yerine bağlantı kur.
        reset = !calls.has(n) && !recycle.has(n) && beyond(f, p.side, p.slot, p.absent, p.margin);
        seq = n;
        throw restart;
      }
    };
    try {
      const match = run(
        home,
        away,
        seed,
        { ...config, recordFrames: true, frameIntervalSeconds: 0.5 },
        orders,
        review,
        inspect,
      );
      for (; ptr < review.probes.length;) {
        const n = review.probes[ptr]!.seq;
        inspect(n, match.events[n]!.snapshot);
      }

      if (config.recordFrames === false) match.frames = [];
      return match;
    } catch (error) {
      if (error !== restart) throw error;
    }
    for (const group of [calls, skipped, recycle])
      for (const old of group) if (old > seq) group.delete(old);
    // Hareketin ileri bakışı düdükle değişebiliyor. Çelişkili karede oyuna devam.
    if (reset) recycle.add(seq);
    else if (calls.delete(seq)) {
      if (!recycle.has(seq)) recycle.add(seq);
      else skipped.add(seq);
    } else calls.add(seq);
  }
  throw new Error("Ofsayt konumu doğrulanamadı");
}

function run(
  homeInput: EngineTeam,
  awayInput: EngineTeam,
  seed: string,
  configOverrides: Partial<EngineConfig>,
  orders: readonly LiveTacticOrder[],
  review?: Review,
  inspect?: (seq: number, f: PositionFrame) => void,
): MatchResult {
  const cfg: EngineConfig = {
    ...DEFAULT_ENGINE_CONFIG,
    ...configOverrides,
    personality: { ...DEFAULT_ENGINE_CONFIG.personality, ...configOverrides.personality },
  };
  const teams: Record<Side, TeamState> = {
    home: buildTeam(
      homeInput,
      "home",
      cfg.tacticStrength,
      cfg.personality.ambitiousBonus,
      cfg.moraleEffect,
    ),
    away: buildTeam(
      awayInput,
      "away",
      cfg.tacticStrength,
      cfg.personality.ambitiousBonus,
      cfg.moraleEffect,
    ),
  };
  // Her karşılaştırma rakibe göreli: maçın ortalama seviyesi referansa kaydırılır.
  setMatchLevel(teams.home, teams.away);
  resolveMarking(teams.home, teams.away);
  const c = createContext(cfg, seed, teams);
  if (review) c.lab = review;
  noteTactic(c, teams.home);
  noteTactic(c, teams.away);
  const halfLength = cfg.matchLengthSeconds / 2;
  const live = new LiveOrderQueue(orders);

  const releases = review ? new Map<number, PositionFrame>() : undefined;
  const contact =
    review && cfg.trialShotControl && cfg.trialContact
      ? { owner: -1, sync: syncMovement }
      : undefined;
  if (review && contact) review.contact = contact;
  const input = {
    contact,
    ...(releases ? { releases } : {}),
    lab: !!review,
    trialCover: !!contact && cfg.trialCover,
    trialShotControl: !!review && cfg.trialShotControl,
    ...(inspect ? { inspect } : {}),
    keyframes: c.keyframes,
    teams,
    insChanges: c.insChanges,
    subs: c.subs,
    shapeChanges: c.shapeChanges,
    personalChanges: c.personalChanges,
    boxWeights: c.boxWeights,
    condition: c.condition,
    brawls: c.brawls,
    duels: c.duels,
    seedHash: cyrb128(seed)[0],
    end: Infinity,
    half: Infinity,
    dt: cfg.frameIntervalSeconds,
  };
  const times: number[] = [];
  const syncTimes = () => {
    while (times.length < c.pending.length) times.push(c.pending[times.length]!.t);
  };
  const stream = review ? movementSteps(input, times, true, 0) : null;
  function syncMovement() {
    if (stream && review) {
      syncTimes();
      const snap = stream.next(c.t);
      if (snap.done) throw new Error("Early movement end");
      review.frame = snap.value;
    }
  }
  const play = () => {
    syncMovement();
    const before = c.minute;
    tickMinutes(c, refreshTeam);
    if (c.minute !== before) {
      // Canlı taktik emirleri, dakikaya bağlı senaryolar (son 15 dakika, erken golün süresi) ve
      // oyuncu değişikliği.
      live.apply(c);
      updateScenarios(c);
      if (cfg.substitutions) manageSubstitutions(c);
    }
    // Karar kaydı yalnızca ölçümde açıktır (`decision-log.ts`); maçı değiştirmez.
    beginDecision(c);
    step(c);
    endDecision(c);
    recordBoxWeights(c);
  };

  /**
   * Bir devreyi oynatır (GAME_DESIGN › Uzatma dakikaları): normal süre dolunca eklenen süre
   * duyurulur (`addedTime`) ve devre o kadar uzar. Eklenen süre, devrede işlenen duraklamaların
   * dakikaya yuvarlanmasıdır. Dönüş: eklenen dakika.
   */
  const playHalf = (index: 0 | 1): number => {
    const S = MODEL.stoppage;
    const period = c.periods[index]!;
    const regulation = period.start + halfLength;
    // Normal sürede saat en çok eklenebilecek süreye kadar akabilir: son aksiyon yarıda kesilmez.
    c.limit = regulation + S.max[index] * 60;
    c.owed = 0;
    c.paused = 0;
    while (c.t < regulation) play();
    // Son aksiyon normal süreyi aştıysa eklenen süre en az o kadardır.
    const overrun = Math.ceil((c.t - regulation) / 60);
    const added = Math.min(S.max[index], Math.max(S.min, Math.round(c.paused / 60), overrun));
    c.limit = regulation + added * 60;
    period.end = c.limit;
    emit(c, "addedTime", null, null, { announced: added });
    while (c.t < c.limit) play();
    return added;
  };

  recordCondition(c);
  recordBoxWeights(c);
  kickoff(c, "home");
  c.firstHalfAdded = playHalf(0);
  tickMinutes(c, refreshTeam);
  // Devre arası: 45. dakikanın emirleri ve değişiklikler (ilk yarının son dakikasında sakatlanan
  // oyuncu ikinci yarıya çıkmaz; dakika kontrolü devre arasını atladığı için önce 47'de çıkıyordu).
  live.apply(c, HALF_TIME_ORDER_MINUTE);
  updateScenarios(c);
  if (cfg.substitutions) manageSubstitutions(c);
  recordBoxWeights(c);
  const half = c.limit;
  input.half = half;
  emit(c, "halfTime", null, null, { at: half });
  c.periods.push({
    start: half,
    clock: halfLength,
    regulationEnd: cfg.matchLengthSeconds,
    end: Infinity,
  });
  kickoff(c, "away");
  playHalf(1);
  c.end = c.limit;
  // Uzatma (kupa): normal süre berabere bittiyse maç aynı akışla sürer; ev sahibi başlar. Eklenen
  // süresi yoktur.
  const extraTime = cfg.extraTimeSeconds > 0 && c.score.home === c.score.away;
  if (extraTime) {
    tickMinutes(c, refreshTeam);
    c.end += cfg.extraTimeSeconds;
    c.periods.push({
      start: c.limit,
      clock: cfg.matchLengthSeconds,
      regulationEnd: cfg.matchLengthSeconds + cfg.extraTimeSeconds,
      end: c.end,
    });
    c.limit = c.end;
    c.owed = 0;
    // Uzatmanın başına denk gelen canlı emirler ve değişiklikler.
    live.apply(c);
    if (cfg.substitutions) manageSubstitutions(c);
    kickoff(c, "home");
    while (c.t < c.end) play();
  }
  tickMinutes(c, refreshTeam);
  keyframe(c);
  emit(c, "fullTime", null, null, { at: c.end });
  // Penaltı atışları maçın rastgele dizisinden, maç bittikten sonra çekilir: maçı değiştirmez.
  const shootout = cfg.penaltyShootout && c.score.home === c.score.away ? penaltyShootout(c) : null;

  const stats = c.stats;
  const totalPos = c.possessionTime.home + c.possessionTime.away || 1;
  stats.possession.home = Math.round((100 * c.possessionTime.home) / totalPos);
  stats.possession.away = 100 - stats.possession.home;

  const movement = (() => {
    input.end = c.end;
    input.half = half;
    if (!stream)
      return simulateMovement(
        input,
        c.pending.map((e) => e.t),
        cfg.recordFrames,
      );
    syncTimes();
    const result = stream.next(Infinity);
    if (!result.done) throw new Error("Incomplete movement");
    return result.value;
  })();
  const frames: PositionFrame[] = movement.frames;

  const raw: MatchEvent[] = c.pending.map((e, seq) => {
    const clock = eventMinute(c.periods[e.period]!, e.t);
    const added = e.announced ?? clock.added;
    return {
      seq,
      t: Math.round(e.t * 10) / 10,
      minute: clock.minute,
      ...(added !== undefined ? { added } : {}),
      type: e.type,
      side: e.side,
      playerId: e.playerId,
      targetPlayerId: e.targetPlayerId,
      zone: e.zone,
      xg: e.xg,
      ...(e.difficulty !== undefined ? { difficulty: e.difficulty } : {}),
      ...(e.shotKind !== undefined ? { shotKind: e.shotKind } : {}),
      ...(e.woodwork !== undefined ? { woodwork: e.woodwork } : {}),
      // Şut anında iki kareyi karıştırmak uçuşun ilk metrelerini şuta ekler.
      // Maç saatini değiştirmeden vuruş başlangıcını kullan.
      snapshot:
        (e.type === "shot" && (e.shotKind === "foot" || (review && cfg.trialShotControl))
          ? releases?.get(e.t)
          : undefined) ?? movement.snapshots[seq]!,
    };
  });
  // Asist: gol olayının ikinci oyuncusu (maç sonu, olaylardan).
  const assists = findAssists(raw);
  const events = raw.map((e) =>
    e.type === "goal" && assists.has(e.seq) ? { ...e, targetPlayerId: assists.get(e.seq)! } : e,
  );

  const lineup = (team: TeamState): LineupEntry[] =>
    team.starters.map((p, slot) => ({
      slot,
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: p.name,
      position: team.baseShape.slots[slot]!.position,
    }));

  const bench = (team: TeamState): BenchEntry[] =>
    team.bench.map((p) => ({
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: p.name,
      position: p.position,
    }));

  const lineups = {
    home: lineup(teams.home),
    away: lineup(teams.away),
    bench: { home: bench(teams.home), away: bench(teams.away) },
  };
  const awards = computeRatings(events, lineups, c.score);

  return {
    meta: {
      home: homeInput.meta ?? null,
      away: awayInput.meta ?? null,
      seed,
      engineVersion:
        review && !configOverrides.tacticalMovement
          ? ENGINE_VERSION + "-tactical-lab-v2.7"
          : ENGINE_VERSION,
    },
    score: c.score,
    stats,
    lineups,
    events,
    frames,
    condition: c.condition,
    finalCondition: { home: finalCondition(teams.home), away: finalCondition(teams.away) },
    ratings: awards.ratings,
    playerOfTheMatchId: awards.playerOfTheMatchId,
    injuries: c.injuries,
    extraTime,
    penalties: shootout?.score ?? null,
    shootout: shootout?.kicks ?? [],
    tactics: c.tactics,
  };
}
