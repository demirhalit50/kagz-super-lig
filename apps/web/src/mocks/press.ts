/**
 * Mock basın toplantısı. Sorular ve hazır cevaplar SAHTE kalıplar (gerçekte sorular spiker
 * tarafından yazılabilir). Kural GAME_DESIGN › Basın toplantısı; sayılar mock ayarlarından gelir.
 * Cevabın sonucu (+1/−1) maç, kulüp ve soru başına sabit seed'le belirlenir.
 */
import { Rng } from "@kagz/engine";
import {
  PRESS_QUESTIONS_PER_MATCH,
  PRESS_TONES,
  type NewsItem,
  type PressAnswer,
  type PressConference,
  type PressRules,
  type PressTone,
} from "@kagz/shared";
import { clubs, fixtures } from "./data";
import { nextFixture } from "./condition";

const QUESTIONS: { text: string; calm: string; harsh: string; troll: string }[] = [
  {
    text: "{o} maçı öncesi takımınız hakkında ne söylemek istersiniz?",
    calm: "Hazırlıklarımızı yaptık, sahada elimizden geleni vereceğiz.",
    harsh: "{o} bu hafta kimle oynadığını anlayacak.",
    troll: "{o} mı? Önce adını doğru yazmayı öğrensinler, sonra konuşuruz.",
  },
  {
    text: "Son haftalardaki performansınızı nasıl değerlendiriyorsunuz?",
    calm: "İyi ve kötü anlarımız oldu, her maçtan bir şey öğreniyoruz.",
    harsh: "Yeterli değil. Oyuncularım bunu biliyor, bu hafta göreceğiz.",
    troll: "Performans mı? Biz sanat yapıyoruz, skorlar sadece ayrıntı.",
  },
  {
    text: "{o} teknik heyeti sizin taktiğinizi çözdüklerini söylüyor. Yorumunuz?",
    calm: "Herkes kendi işine baksın, biz kendi planımıza odaklıyız.",
    harsh: "Çözdülerse sahada gösterirler. Ben pek sanmıyorum.",
    troll: "Benim taktiğimi ben bile çözemedim, onlar nasıl çözsün?",
  },
  {
    text: "Taraftarlarınıza bu maç için bir mesajınız var mı?",
    calm: "Desteğiniz bizim için çok değerli, birlikte kazanacağız.",
    harsh: "Tribünler dolsun, bu maç bizim maçımız.",
    troll: "Gelirken börek getirin, ilk yarı uzun sürebilir.",
  },
  {
    text: "Kadroda sakat ya da cezalı oyuncu var mı, kimlerle başlayacaksınız?",
    calm: "Son kararı maç günü vereceğiz, herkes hazır olmalı.",
    harsh: "Kim sahaya çıkarsa çıksın, herkes savaşacak.",
    troll: "On bir kişiyle başlamayı düşünüyoruz, sürpriz olmasın.",
  },
  {
    text: "Açık artırmada bu hafta sessiz kaldınız. Bütçe mi bitti?",
    calm: "Doğru oyuncu çıkarsa elbette değerlendiririz.",
    harsh: "Kadromuz yeterli. Başkalarının harcamasını konuşmayalım.",
    troll: "Bütçe bitmedi, sadece cüzdanın şifresini unuttum.",
  },
];

const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";

type Stored = PressAnswer & { at: number };
/** `${clubId}:${fixtureId}` → soru id → cevap. */
const answers = new Map<string, Map<string, Stored>>();
export const resetPress = () => answers.clear();

function questionsFor(clubId: string, fixtureId: string) {
  const rng = new Rng(`kagz-mock-press-${fixtureId}-${clubId}`);
  const pool = QUESTIONS.map((q, i) => ({ q, i }));
  const picked: typeof pool = [];
  while (picked.length < PRESS_QUESTIONS_PER_MATCH) {
    picked.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  }
  return picked;
}

export const moraleOf = (total: number, rules: PressRules) =>
  total >= rules.threshold ? 1 : total <= -rules.threshold ? -1 : 0;

export function pressConference(
  clubId: string,
  rules: PressRules,
  lockMinutes: number,
): PressConference | null {
  const f = nextFixture(clubId);
  if (!f) return null;
  const opponentClubId = f.homeClubId === clubId ? f.awayClubId : f.homeClubId;
  const deadline = Date.parse(f.scheduledAt) - lockMinutes * 60_000;
  const given = answers.get(`${clubId}:${f.id}`);
  const fill = (t: string) => t.replace("{o}", clubName(opponentClubId));
  const questions = questionsFor(clubId, f.id).map(({ q, i }) => {
    const a = given?.get(`q${i}`);
    return {
      id: `q${i}`,
      text: fill(q.text),
      options: PRESS_TONES.map((tone) => ({ tone, text: fill(q[tone]) })),
      answer: a ? { tone: a.tone, delta: a.delta } : null,
    };
  });
  const total = questions.reduce((s, q) => s + (q.answer?.delta ?? 0), 0);
  return {
    fixtureId: f.id,
    opponentClubId,
    deadline: new Date(deadline).toISOString(),
    // Mock fikstür tarihleri sabit (geçmişte kalabilir): kilit yalnızca maçın durumundan okunur.
    // Gerçek sunucu `deadline` geçince de kapatır.
    open: f.status === "scheduled",
    questions,
    total,
    morale: moraleOf(total, rules),
    rules,
  };
}

export type PressOutcome =
  { ok: true } | { ok: false; status: 404 | 409; code: string; message: string };

export function answerPress(
  clubId: string,
  body: { fixtureId: string; questionId: string; tone: PressTone },
  rules: PressRules,
  lockMinutes: number,
  now = Date.now(),
): PressOutcome {
  const pc = pressConference(clubId, rules, lockMinutes);
  if (!pc || pc.fixtureId !== body.fixtureId) {
    return {
      ok: false,
      status: 409,
      code: "stale_fixture",
      message: "Bu maçın basın toplantısı geçti",
    };
  }
  if (!pc.open) {
    return { ok: false, status: 409, code: "press_closed", message: "Cevap süresi doldu" };
  }
  const q = pc.questions.find((x) => x.id === body.questionId);
  if (!q) return { ok: false, status: 404, code: "not_found", message: "Soru bulunamadı" };
  if (q.answer) {
    return { ok: false, status: 409, code: "already_answered", message: "Bu soru cevaplandı" };
  }
  const rng = new Rng(`kagz-mock-press-answer-${pc.fixtureId}-${clubId}-${q.id}-${body.tone}`);
  const chance =
    body.tone === "harsh"
      ? rules.harshSuccessChance
      : body.tone === "troll"
        ? rules.trollSuccessChance
        : null;
  const delta = chance === null ? 0 : rng.next() < chance ? 1 : -1;
  const key = `${clubId}:${pc.fixtureId}`;
  const map = answers.get(key) ?? new Map<string, Stored>();
  map.set(q.id, { tone: body.tone, delta, at: now });
  answers.set(key, map);
  return { ok: true };
}

const SPIKER_TAKE: Record<PressTone, string> = {
  calm: "Sakin ve olgun bir açıklama. Spiker Rıza dinlerken uyuyakaldı.",
  harsh: "Sert çıkış! Spiker Rıza'ya göre bu sözler soyunma odasına kadar duyuldu.",
  troll: "Spiker Rıza gülmekten mikrofonu düşürdü.",
};

/** Cevaplanan basın toplantıları haber akışına röportaj olarak düşer (sonuç yazılmaz). */
export function pressNews(): NewsItem[] {
  const items: NewsItem[] = [];
  for (const [key, map] of answers) {
    const [clubId, fixtureId] = key.split(":") as [string, string];
    const pc = pressConference(
      clubId,
      { harshSuccessChance: 0, trollSuccessChance: 0, threshold: 1, effect: 0 },
      0,
    );
    for (const [questionId, a] of map) {
      const q =
        pc?.fixtureId === fixtureId ? pc.questions.find((x) => x.id === questionId) : undefined;
      if (!q) continue;
      const said = q.options.find((o) => o.tone === a.tone)?.text ?? "";
      items.push({
        id: `news-press-${clubId}-${fixtureId}-${questionId}`,
        kind: "interview",
        title: `${clubName(clubId)} menajeri basın toplantısında`,
        body: `"${said}" ${SPIKER_TAKE[a.tone]}`,
        publishedAt: new Date(a.at).toISOString(),
        author: "Spiker Rıza",
        source: "ai",
        fixtureId,
        clubIds: [clubId],
        playerIds: [],
      });
    }
  }
  return items;
}

/** Basın toplantısında rakibe verilen sert ve trol cevaplar (derbi gerginliği için). */
export function pressRemarks(): {
  clubId: string;
  opponentClubId: string;
  fixtureId: string;
  count: number;
}[] {
  const out = [];
  for (const [key, map] of answers) {
    const [clubId, fixtureId] = key.split(":") as [string, string];
    const f = fixtures.find((x) => x.id === fixtureId);
    if (!f) continue;
    const count = [...map.values()].filter((a) => a.tone !== "calm").length;
    if (count === 0) continue;
    const opponentClubId = f.homeClubId === clubId ? f.awayClubId : f.homeClubId;
    out.push({ clubId, opponentClubId, fixtureId, count });
  }
  return out;
}
