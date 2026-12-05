/**
 * Mock veri. Gerçek motor ve üreticiyle deterministik olarak üretilir; böylece maç ekranı
 * backend olmadan da gerçek motor çıktısını oynatır. Tüm yanıtlar shared şemalarına uyar.
 */
import {
  ENGINE_VERSION,
  Rng,
  autoPickTactic,
  generateBalancedSquads,
  simulateMatch,
  type EngineTeam,
  type GeneratedPlayer,
  type MatchResult,
} from "@kagz/engine";
import {
  FORFEIT_SCORE,
  FRAME_INTERVAL_SECONDS,
  generateDoubleRoundRobin,
  matchInputPreimage,
  ALL_ATTRIBUTES,
  ATTRIBUTE_CHANGE_WEEKS,
  GOALKEEPING_ATTRIBUTES,
  type Club,
  type AbilityHistoryPoint,
  type AttributeChanges,
  type ConditionSample,
  type Fixture,
  type LiveTacticOrder,
  type MatchDetail,
  type MatchReplay,
  type MatchVerification,
  type PlayerPublic,
  type User,
} from "@kagz/shared";
import { sha256Hex } from "./sha256";

const CLUBS: Array<Omit<Club, "id" | "ownerName" | "isBot">> = [
  {
    name: "Boğaziçi Martıları",
    shortName: "BOM",
    primaryColor: "#4C9AFF",
    secondaryColor: "#FFFFFF",
    stadiumName: "Boğaziçi Arena",
  },
  {
    name: "Ege Rüzgarı SK",
    shortName: "EGE",
    primaryColor: "#00B8D9",
    secondaryColor: "#0E141B",
    stadiumName: "Ege Arena",
  },
  {
    name: "Kapadokya Atlıları",
    shortName: "KAP",
    primaryColor: "#C77D3A",
    secondaryColor: "#FFF4E0",
    stadiumName: "Kapadokya Arena",
  },
  {
    name: "Toros Kaplanları",
    shortName: "TOR",
    primaryColor: "#FF9F43",
    secondaryColor: "#1B1B1B",
    stadiumName: "Toros Arena",
  },
  {
    name: "Karadeniz Fırtınası",
    shortName: "KDF",
    primaryColor: "#2E7D32",
    secondaryColor: "#E8F5E9",
    stadiumName: "Karadeniz Arena",
  },
  {
    name: "Mezopotamya Yıldızları",
    shortName: "MEZ",
    primaryColor: "#8E44AD",
    secondaryColor: "#F5E6FF",
    stadiumName: "Mezopotamya Arena",
  },
  {
    name: "Trakya Şahinleri",
    shortName: "TRK",
    primaryColor: "#C0392B",
    secondaryColor: "#FFFFFF",
    stadiumName: "Trakya Arena",
  },
  {
    name: "Akdeniz Yunusları",
    shortName: "AKD",
    primaryColor: "#1ABC9C",
    secondaryColor: "#0B3D35",
    stadiumName: "Akdeniz Arena",
  },
  {
    name: "Erciyes Kurtları",
    shortName: "ERC",
    primaryColor: "#7F8C8D",
    secondaryColor: "#F1C40F",
    stadiumName: "Erciyes Arena",
  },
  {
    name: "Fırat Kartalları",
    shortName: "FIR",
    primaryColor: "#F1C40F",
    secondaryColor: "#1F2D3D",
    stadiumName: "Fırat Arena",
  },
  {
    name: "Uludağ Ayıları",
    shortName: "ULU",
    primaryColor: "#6D4C41",
    secondaryColor: "#EFEBE9",
    stadiumName: "Uludağ Arena",
  },
  {
    name: "Van Gölü Kedileri",
    shortName: "VAN",
    primaryColor: "#ECF0F1",
    secondaryColor: "#2C3E50",
    stadiumName: "Van Arena",
  },
];

/** Mock modunda oturum açmış kullanıcı (kulüp 1'in sahibi, admin). */
/**
 * Mock giriş bilgileri: `.env.example`'daki SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD ile aynıdır,
 * böylece mock ve gerçek sunucuda (seed sonrası) aynı test hesabıyla girilir.
 */
export const MOCK_PASSWORD = "admin12345";

export const mockUser: User = {
  id: "user-1",
  email: "admin@kagz.local",
  displayName: "Halit",
  role: "admin",
  clubId: "club-1",
};

/** Mock misafir (GAME_DESIGN › Misafir): kulübü yok, favorisi 3. kulüp. Şifre aynı. */
export const mockGuest: User = {
  id: "user-guest",
  email: "misafir@kagz.local",
  displayName: "Misafir Deniz",
  role: "guest",
  clubId: null,
  favoriteClubId: "club-3",
};

/**
 * Mock'ta menajerli ikinci kulüp (takas ekranı için): son kulübü uydurma bir menajer yönetir.
 * Bu menajerle giriş yapılamaz; gelen takas teklifi mock'ta tohumlanır.
 */
export const MOCK_TRADE_PARTNER_ID = `club-${CLUBS.length}`;
const MOCK_PARTNER_MANAGER = "Selin Aksoy";

export const clubs: Club[] = CLUBS.map((c, i) => ({
  ...c,
  id: `club-${i + 1}`,
  ownerName: i === 0 ? mockUser.displayName : i === CLUBS.length - 1 ? MOCK_PARTNER_MANAGER : null,
  isBot: i !== 0 && i !== CLUBS.length - 1,
}));

const squads = generateBalancedSquads(new Rng("kagz-mock-v1"), clubs.length);

/** Mock'ta potansiyel aralığı basitçe üretilir; gerçek PO istemciye hiç gelmez. */
export function publicSquad(
  clubId: string,
  squad: readonly GeneratedPlayer[],
  salt: number,
): PlayerPublic[] {
  return squad.map((p, i) => {
    const below = 3 + ((i * 7 + salt) % 10);
    const min = Math.max(p.currentAbility, p.potential - below);
    return {
      id: `${clubId}-p${i + 1}`,
      clubId,
      firstName: p.firstName,
      lastName: p.lastName,
      age: p.age,
      position: p.position,
      shirtNumber: i + 1,
      attributes: p.attributes,
      currentAbility: p.currentAbility,
      personality: p.personality,
      potentialRange: { min, max: Math.min(100, min + 16) },
    };
  });
}

export const playersByClub = new Map<string, PlayerPublic[]>(
  clubs.map((club, ci) => [club.id, publicSquad(club.id, squads[ci]!, ci)]),
);

/**
 * Mock sakatlık, ceza ve sarı kartlar (gerçeğinde sunucu maç sonuçlarından doldurur). Her kulübün
 * en yetenekli saha oyuncularından biri sakat, biri cezalı; birkaçında sarı kart birikmiş.
 */
for (const [ci, club] of clubs.entries()) {
  const outfield = (playersByClub.get(club.id) ?? [])
    .filter((p) => p.position !== "GK")
    .sort((a, b) => b.currentAbility - a.currentAbility);
  const [a, b, c, d] = outfield;
  if (a && ci % 2 === 0) a.injuredMatches = 1 + (ci % 3);
  if (b && ci % 3 === 0) b.suspendedMatches = 1;
  if (c) c.yellowCards = 1 + (ci % 3);
  if (d && ci % 2 === 1) d.yellowCards = 1;
}

/**
 * Mock sezon puan ortalaması (gerçeğinde sunucu oynanmış maçların puanlarından hesaplar): ilk 16
 * oyuncuda 5,6–8,0 arası; yedeklerin daha az maçı var, kalanların puanı yok.
 */
for (const [ci, club] of clubs.entries()) {
  for (const [i, p] of (playersByClub.get(club.id) ?? []).entries()) {
    if (i >= 16) continue;
    const average = Math.round(56 + ((i * 13 + ci * 7) % 25)) / 10;
    p.seasonRating = { average, matches: i < 11 ? 6 : 1 + ((i + ci) % 4) };
  }
}

/** Bu sezon ligde (ve kupada) oynayan kulüpler: sonraki sezon katılacak botlar hariç. */
export const leagueClubIds = () => clubs.filter((c) => !c.joinsSeason).map((c) => c.id);

/** Kulüpsüz oyuncular (süper admin düzeltmesiyle serbest bırakılanlar). */
export const freeAgents: PlayerPublic[] = [];
const initialPlayers = structuredClone([...playersByClub]);
const initialClubs = structuredClone(clubs);

/** Testler için: oyuncuları ve kulüp verisini ilk hâline döndürür. */
export function resetPlayers() {
  clubs.splice(0, clubs.length, ...structuredClone(initialClubs));
  playersByClub.clear();
  for (const [id, list] of structuredClone(initialPlayers)) playersByClub.set(id, list);
  freeAgents.length = 0;
}

/** İlk iki hafta oynanmış kabul edilir. */
const PLAYED_ROUNDS = 2;
const START = Date.UTC(2026, 0, 6, 18); // Salı 21:00 (İstanbul)

export const fixtures: Fixture[] = generateDoubleRoundRobin(clubs.map((c) => c.id)).map((p, i) => {
  const week = Math.floor((p.round - 1) / 2);
  const date = new Date(START + (week * 7 + (p.round % 2 === 0 ? 3 : 0)) * 86_400_000);
  return {
    id: `fx-${i + 1}`,
    season: 1,
    round: p.round,
    homeClubId: p.home,
    awayClubId: p.away,
    scheduledAt: date.toISOString(),
    status: p.round <= PLAYED_ROUNDS ? "played" : "scheduled",
    seedHash: sha256Hex(`mock-seed-fx-${i + 1}`),
    score: null,
  };
});

/**
 * Canlı yayını denemek için: kendi kulübünün ilk oynanmamış maçı "canlı" ve sayfa açılmadan
 * 1 dakika önce başlamış sayılır (ortak saat bu andan hesaplanır). Bkz. `mocks/live.ts`.
 */
export const LIVE_FIXTURE_ID = (() => {
  const f = fixtures.find(
    (x) =>
      x.status === "scheduled" &&
      (x.homeClubId === mockUser.clubId || x.awayClubId === mockUser.clubId),
  )!;
  f.status = "live";
  f.scheduledAt = new Date(Date.now() - 60_000).toISOString();
  return f.id;
})();

function engineTeam(clubId: string): EngineTeam {
  const players = playersByClub.get(clubId)!;
  return {
    meta: { id: clubId, name: clubs.find((c) => c.id === clubId)!.name },
    players: players.map((p) => ({
      id: p.id,
      name: `${p.firstName} ${p.lastName}`,
      shirtNumber: p.shirtNumber,
      position: p.position,
      age: p.age,
      attributes: p.attributes,
    })),
    tactic: autoPickTactic(players),
  };
}

/**
 * Doğrulama paketi (gerçeği sunucuda): seed, girdi ve sonuç. Mock girdide günün formu yok;
 * özetler gerçek sha256.
 */
export function matchVerification(f: Fixture): MatchVerification {
  const seed = seedOf(f.id);
  const input = {
    config: { ...MOCK_ENGINE },
    home: engineTeam(f.homeClubId),
    away: engineTeam(f.awayClubId),
  };
  const r = getResult(f);
  return {
    fixtureId: f.id,
    seed,
    seedHash: sha256Hex(seed),
    inputHash: sha256Hex(matchInputPreimage(seed, input)),
    engineVersion: ENGINE_VERSION,
    input,
    score: r.score,
    stats: r.stats,
    ...(liveOrdersOf(f.id).length > 0 ? { liveOrders: liveOrdersOf(f.id) } : {}),
  };
}

const results = new Map<string, MatchResult>();
/** Canlı taktik emirleri (mock; gerçeği sunucuda `matches.live_orders`). */
const liveOrders = new Map<string, LiveTacticOrder[]>();

export const liveOrdersOf = (fixtureId: string): LiveTacticOrder[] =>
  liveOrders.get(fixtureId) ?? [];

/** Maçın motor girdisindeki taktik (mock'ta otomatik seçilir). */
export const matchTactic = (clubId: string) => engineTeam(clubId).tactic;

/**
 * Canlı taktik emri ekler ve maçı emirlerle yeniden simüle eder (sunucudaki gibi; emrin
 * dakikasından önceki her şey aynı kalır). Yeni sonucu döner.
 */
export function addLiveOrder(fixture: Fixture, order: LiveTacticOrder): MatchResult {
  liveOrders.set(fixture.id, [...liveOrdersOf(fixture.id), order]);
  results.delete(fixture.id);
  return getResult(fixture);
}

/** Testler için: canlı taktik emirlerini siler. */
export function resetLiveOrders() {
  for (const id of liveOrders.keys()) results.delete(id);
  liveOrders.clear();
}
/** Yeniden oynatılan maçların sayacı: seed `mock-seed-<id>`, sonra `-r1`, `-r2`… */
const replays = new Map<string, number>();

export function seedOf(fixtureId: string): string {
  const n = replays.get(fixtureId) ?? 0;
  return `mock-seed-${fixtureId}${n ? `-r${n}` : ""}`;
}

/**
 * Admin yeniden oynatması (mock): sonuç silinir, yeni seed, yeni seed hash'i hemen yayımlanır,
 * maç `scheduledAt`te yeniden oynanacak. Gerçek kural sunucuda (shared `ReplayFixtureBodySchema`).
 */
export function replayFixture(fixture: Fixture, scheduledAt: string) {
  replays.set(fixture.id, (replays.get(fixture.id) ?? 0) + 1);
  results.delete(fixture.id);
  fixture.status = "scheduled";
  fixture.score = null;
  fixture.scheduledAt = scheduledAt;
  fixture.seedHash = sha256Hex(seedOf(fixture.id));
}

/**
 * Admin maç iptali (mock; gerçek kural sunucuda, shared `CancelFixtureBodySchema`): `void`
 * oynanmamış sayar, `forfeit` kazanan tarafa 3-0 yazar.
 */
export function cancelFixture(
  fixture: Fixture,
  mode: "void" | "forfeit",
  winner?: "home" | "away",
) {
  results.delete(fixture.id);
  if (mode === "void") {
    fixture.status = "cancelled";
    fixture.score = null;
    return;
  }
  fixture.status = "played";
  fixture.forfeit = true;
  fixture.score =
    winner === "home" ? { home: FORFEIT_SCORE, away: 0 } : { home: 0, away: FORFEIT_SCORE };
}

/**
 * Ligi yeniden başlat (mock): bütün sonuçlar silinir, maçlar `startsOn`dan başlayarak aynı
 * aralıklarla yeniden planlanır, seed'ler yenilenir. Gerçek fikstür sunucuda yeniden çekilir.
 */
export function restartSeason(startsOn: string) {
  const first = Math.min(...fixtures.map((f) => Date.parse(f.scheduledAt)));
  const shift = Date.parse(`${startsOn}T18:00:00+03:00`) - first;
  for (const f of fixtures) {
    replays.set(f.id, (replays.get(f.id) ?? 0) + 1);
    results.delete(f.id);
    f.status = "scheduled";
    f.score = null;
    delete f.forfeit;
    f.scheduledAt = new Date(Date.parse(f.scheduledAt) + shift).toISOString();
    f.seedHash = sha256Hex(seedOf(f.id));
  }
}

/**
 * Mock maçları oyuncu değişikliği açık oynar (sunucu gibi; yedekler ekranda görünür). Kavga
 * (GAME_DESIGN › Derbiler › Kavga): sunucu olasılığı iki kulübün gerginliğinden hesaplar; mock'ta
 * bütün eşleşmeler gergin sayılır (gerginlik 30 → %15) ki kavgalı maçlar ekranda görülebilsin.
 */
const MOCK_ENGINE = {
  substitutions: true,
  brawl: { chance: 0.15, redChance: 0.4, minCards: 2, maxCards: 4 },
} as const;

/** Maçı ilk istendiğinde gerçek motorla simüle eder ve önbelleğe alır. */
export function getResult(fixture: Fixture): MatchResult {
  let r = results.get(fixture.id);
  if (!r) {
    r = simulateMatch(
      engineTeam(fixture.homeClubId),
      engineTeam(fixture.awayClubId),
      seedOf(fixture.id),
      MOCK_ENGINE,
      liveOrdersOf(fixture.id),
    );
    results.set(fixture.id, r);
  }
  return r;
}

const quickResults = new Map<string, MatchResult>();
/** Konumsuz hızlı simülasyon (olaylar ve skor); önbellekli. */
export function quickResult(f: Fixture): MatchResult {
  const key = `${f.id}:${seedOf(f.id)}`;
  let r = results.get(f.id) ?? (liveOrdersOf(f.id).length ? undefined : quickResults.get(key));
  if (!r && liveOrdersOf(f.id).length) r = getResult(f);
  if (!r) {
    r = simulateMatch(engineTeam(f.homeClubId), engineTeam(f.awayClubId), seedOf(f.id), {
      ...MOCK_ENGINE,
      recordFrames: false,
    });
    quickResults.set(key, r);
  }
  return r;
}

/** Skorları hesaplamak için yalnızca konumsuz hızlı simülasyon. */
export function fixturesWithScores(): Fixture[] {
  return fixtures.map((f) => {
    if (f.status !== "played" || f.forfeit) return f;
    return { ...f, score: quickResult(f).score };
  });
}

export function matchDetail(fixture: Fixture): MatchDetail {
  if (fixture.status === "live") {
    // Canlıyken yalnızca kadrolar; olay, istatistik, skor ve seed canlı akıştan/maç sonunda.
    return { fixture, seed: null, stats: null, lineups: getResult(fixture).lineups, events: [] };
  }
  if (fixture.status !== "played" || fixture.forfeit) {
    // Hükmen maç oynanmadı: olay, istatistik ve tekrar yok.
    return { fixture, seed: null, stats: null, lineups: null, events: [] };
  }
  const r = getResult(fixture);
  return {
    fixture: { ...fixture, score: r.score },
    seed: seedOf(fixture.id),
    stats: r.stats,
    lineups: r.lineups,
    events: r.events,
    ...mockRatings(fixture, r),
  };
}

/**
 * SAHTE oyuncu puanları: motor bunu henüz üretmiyor (Faz 2 [B]). Ekranı geliştirmek için
 * olaylardan türeyen deterministik değerler (gol, isabetli şut, top kapma, kurtarış, sonuç).
 * Gerçek formül motorda olacak; buradaki sayılar oyun kuralı değildir.
 */
function mockRatings(
  fixture: Fixture,
  r: MatchResult,
): Pick<MatchDetail, "ratings" | "playerOfTheMatchId"> {
  const rng = new Rng(`mock-ratings-${fixture.id}`);
  const bonus = new Map<string, number>();
  const add = (id: string | null, v: number) => id && bonus.set(id, (bonus.get(id) ?? 0) + v);
  const keeper = (side: "home" | "away") => r.lineups[side][0]?.playerId ?? null;
  for (const e of r.events) {
    if (e.type === "goal") {
      add(e.playerId, 1);
      if (e.side) add(keeper(e.side === "home" ? "away" : "home"), -0.3);
    } else if (e.type === "save" || e.type === "tackle" || e.type === "interception") {
      add(e.playerId, e.type === "save" ? 0.2 : 0.03);
    } else if (e.type === "shot") add(e.playerId, 0.1);
  }
  const diff = r.score.home - r.score.away;
  const side = (s: "home" | "away") => {
    const result = Math.sign(s === "home" ? diff : -diff) * 0.3;
    return r.lineups[s].map((p) => ({
      playerId: p.playerId,
      rating:
        Math.round(
          Math.min(
            10,
            Math.max(3, 6.2 + result + (bonus.get(p.playerId) ?? 0) + rng.range(-0.5, 0.5)),
          ) * 10,
        ) / 10,
    }));
  };
  const ratings = { home: side("home"), away: side("away") };
  const best = [...ratings.home, ...ratings.away].reduce((a, b) => (b.rating > a.rating ? b : a));
  return { ratings, playerOfTheMatchId: best.playerId };
}

/**
 * SAHTE maç içi kondisyon: motor bunu henüz üretmiyor (Faz 1 [B]). Ekranı geliştirmek için
 * oyuncunun kondisyon özelliğine göre 100'den yavaşça düşen deterministik değerler.
 * Gerçek kural motorda olacak; buradaki sayılar oyun kuralı değildir.
 */
function mockCondition(fixture: Fixture, r: MatchResult): ConditionSample[] {
  const rng = new Rng(`mock-condition-${fixture.id}`);
  const lastMinute = Math.max(90, ...r.events.map((e) => e.minute));
  const rates = (side: "home" | "away") => {
    const clubId = side === "home" ? fixture.homeClubId : fixture.awayClubId;
    const byId = new Map((playersByClub.get(clubId) ?? []).map((p) => [p.id, p]));
    return r.lineups[side].map((entry) => {
      const stamina = byId.get(entry.playerId)?.attributes.physical.stamina ?? 10;
      const base = entry.slot === 0 ? 0.12 : 0.3 + (20 - stamina) * 0.02;
      return base * rng.range(0.85, 1.15);
    });
  };
  const home = rates("home");
  const away = rates("away");
  const at = (rate: number, m: number) => Math.max(35, Math.round(100 - rate * m));
  return Array.from({ length: lastMinute + 1 }, (_, m) => ({
    minute: m,
    home: home.map((rate) => at(rate, m)),
    away: away.map((rate) => at(rate, m)),
  }));
}

export function matchReplay(fixture: Fixture): MatchReplay {
  const r = getResult(fixture);
  return {
    fixtureId: fixture.id,
    frameInterval: FRAME_INTERVAL_SECONDS,
    frames: r.frames,
    condition: mockCondition(fixture, r),
  };
}

/**
 * SAHTE gelişim okları: son 4 haftada değişen birkaç özellik (genç oyuncu artmış, 30+ oyuncu biraz
 * düşmüş, arada değişmemiş). Ekranı geliştirmek için deterministik; sunucu gerçek haftalık kayıttan
 * hesaplar (`attributeChanges`), buradaki sayılar oyun kuralı değildir.
 */
export function mockAttributeChanges(p: PlayerPublic): AttributeChanges {
  const hash = [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 11);
  const sign = p.age <= 24 ? 1 : p.age >= 30 ? -1 : 0;
  const keys = ALL_ATTRIBUTES.filter((k) =>
    p.position === "GK" ? true : !(GOALKEEPING_ATTRIBUTES as readonly string[]).includes(k),
  );
  const changes: AttributeChanges["changes"] = {};
  if (sign !== 0) {
    for (let n = 0; n < 1 + (hash % 3); n++) {
      const key = keys[(hash * (n + 3)) % keys.length]!;
      changes[key] = sign * (n === 0 && sign > 0 && hash % 2 ? 2 : 1);
    }
  }
  return { weeks: ATTRIBUTE_CHANGE_WEEKS, changes };
}

/**
 * Mock MY geçmişi: veride tek sezon olduğu için önceki sezonlar yaşa göre makul biçimde uydurulur
 * (genç oyuncu her sezon belirgin gelişmiş, 29+ oyuncu biraz düşmüş). Sezon numaraları 1'in altına
 * inmesin diye son nokta en az `geçmiş + 1`. sezon sayılır (yalnızca mock; gerçek ligin ilk
 * sezonunda grafik tek noktadır). Sunucu gerçek kaydı döner.
 */
export function playerHistory(p: PlayerPublic): AbilityHistoryPoint[] {
  const back = Math.max(0, Math.min(4, p.age - 17));
  const season = Math.max(back + 1, ...fixtures.map((f) => f.season));
  const jitter = [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7);
  const points: AbilityHistoryPoint[] = [];
  let ca = p.currentAbility;
  for (let k = 0; k <= back; k++) {
    if (k > 0) {
      const age = p.age - k + 1; // bu sezona girerken yaşı
      const growth = age <= 21 ? 6 : age <= 24 ? 4 : age <= 28 ? 1 : -2;
      ca = Math.min(100, Math.max(1, ca - growth - ((jitter + k) % 3) + 1));
    }
    points.unshift({ season: season - k, age: p.age - k, currentAbility: ca });
  }
  return points;
}
