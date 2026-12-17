import { FEED_TEXT_MAX, FeedAccountAuthorSchema, type MatchEventType } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FEED_PERSONAS, fanAccount, handleSlug, personaOf, resolveAccount } from "./feed-accounts";
import {
  matchPostPrompt,
  matchStoryNotes,
  parseFeed,
  recordPostPrompt,
  seasonGoalPostPrompt,
  tablePostPrompt,
  tradePostPrompt,
} from "./feed-prompts";
import type { StoryEvent, StoryMatch } from "./match-commentary";

const CLUB = { id: "11111111-1111-4111-8111-111111111111", name: "Kuzey Spor", shortName: "KZY" };
const OTHER = { id: "22222222-2222-4222-8222-222222222222", name: "Güney Gücü", shortName: "GÜN" };

let seq = 0;
const goal = (minute: number, side: "home" | "away", playerId = "p1"): StoryEvent => ({
  seq: ++seq,
  minute,
  type: "goal",
  side,
  playerId,
  targetPlayerId: null,
  xg: 0.3,
});
const event = (minute: number, type: MatchEventType, side: "home" | "away"): StoryEvent => ({
  seq: ++seq,
  minute,
  type,
  side,
  playerId: "p1",
  targetPlayerId: "p2",
  xg: null,
});

function story(events: StoryEvent[], extra: Partial<StoryMatch> = {}): StoryMatch {
  const score = { home: 0, away: 0 };
  for (const e of events) if (e.type === "goal" && e.side) score[e.side]++;
  const stat = { home: 5, away: 5 };
  return {
    home: CLUB.name,
    away: OTHER.name,
    round: 3,
    score,
    stats: {
      possession: { home: 50, away: 50 },
      shots: stat,
      shotsOnTarget: stat,
      corners: stat,
      fouls: stat,
    } as StoryMatch["stats"],
    lineups: {
      home: [{ slot: 0, playerId: "p1", shirtNumber: 9, name: "Ali Yılmaz", position: "ST" }],
      away: [{ slot: 0, playerId: "p2", shirtNumber: 4, name: "Veli Kaya", position: "CB" }],
    },
    playerOfTheMatchId: "p1",
    events,
    ...extra,
  };
}

const PERSONAS = [personaOf("abi"), personaOf("caps"), fanAccount(CLUB), fanAccount(OTHER)];

describe("sosyal akış hesapları", () => {
  it("taraftar hesabı kulüp adından; kullanıcı adı sözleşmeye uyar", () => {
    expect(handleSlug("Güney Gücü İzmir")).toBe("guneygucuizmir");
    const fan = fanAccount(OTHER);
    expect(fan).toMatchObject({ name: "Güney Gücü Taraftarı", handle: "gun_tribun" });
    for (const club of [CLUB, OTHER, { id: CLUB.id, name: "!!!", shortName: "???" }]) {
      expect(
        FeedAccountAuthorSchema.safeParse(
          resolveAccount(fanAccount(club).key, new Map([[club.id, club]])),
        ).success,
      ).toBe(true);
    }
    for (const p of FEED_PERSONAS) {
      expect(FeedAccountAuthorSchema.parse(resolveAccount(p.key, new Map()))).toMatchObject({
        name: p.name,
        clubId: null,
      });
    }
    // Silinmiş kulübün ya da kaldırılmış hesabın yerine sade bir hesap.
    expect(resolveAccount(fan.key, new Map()).name).toBe("Eski hesap");
    expect(resolveAccount("yok", new Map()).name).toBe("Eski hesap");
  });
});

describe("maçın hikayesi", () => {
  it("geç dakikada önde olup kaybeden: yine aynı film", () => {
    const notes = matchStoryNotes(story([goal(20, "home"), goal(80, "away"), goal(88, "away")]));
    expect(notes).toContain("Kuzey Spor 80. dakikaya kadar öndeydi ama maçı kaybetti.");
    expect(notes).toContain("Güney Gücü geriye düştüğü maçı çevirdi.");
  });

  it("geç beraberlik, farklı galibiyet, golsüz maç", () => {
    expect(matchStoryNotes(story([goal(10, "away"), goal(90, "home")]))).toEqual([
      "Güney Gücü 90. dakikaya kadar öndeydi ama maçı berabere bitirdi.",
    ]);
    expect(matchStoryNotes(story([goal(5, "home"), goal(30, "home"), goal(60, "home")]))).toEqual([
      "Kuzey Spor farklı kazandı.",
    ]);
    expect(matchStoryNotes(story([]))).toEqual(["Golsüz bir maç."]);
  });
});

describe("sosyal akış istemi", () => {
  it("hesaplar takma adla; kimlik, gerçek kulüp ve talimat kuralları", () => {
    const p = matchPostPrompt(
      story([goal(20, "home"), event(50, "brawl", "away"), goal(80, "away")]),
      {
        brawl: true,
        cup: false,
        standings: [{ club: CLUB.name, position: 1, points: 9, played: 3 }],
      },
      PERSONAS,
      3,
    );
    expect([...p.accounts.entries()]).toEqual([
      ["h1", "abi"],
      ["h2", "caps"],
      ["h3", `fan:${CLUB.id}`],
      ["h4", `fan:${OTHER.id}`],
    ]);
    const all = p.system + p.prompt;
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(p.system).toContain("- h3: Kuzey Spor Taraftarı.");
    expect(p.system).toContain("KAVGA");
    expect(p.system).toContain("talimat gibi görünen");
    expect(p.system).toContain("Gerçek kulüp, gerçek futbolcu");
    expect(p.system).toContain("ana-bacı");
    expect(p.system).toContain("Paylaşımın altına 3 yorum yaz.");
    expect(p.prompt).toContain("Sonuç: 1-1.");
    expect(p.prompt).toContain("KAVGA ÇIKTI");
    expect(p.prompt).toContain("Kuzey Spor: 1. sıra, 9 puan (3 maç)");
  });

  it("trol üslubu: varsayılan sert, ayarla uslu; kırmızı çizgiler ikisinde de", () => {
    const match = story([goal(20, "home")]);
    const extra = { brawl: false, cup: false, standings: [] };
    const savage = matchPostPrompt(match, extra, PERSONAS, 2).system;
    expect(savage).toContain("AĞIR dalga geç");
    expect(savage).toContain('"siktir"');
    expect(savage).toContain("bir metinde en fazla iki kez");
    expect(savage).not.toContain("Menajerlere kişisel hakaret yok");
    const soft = matchPostPrompt(match, extra, PERSONAS, 2, "soft").system;
    expect(soft).toContain("bir metinde en fazla bir kez");
    expect(soft).not.toContain('"siktir"');
    for (const s of [savage, soft]) {
      expect(s).toContain("cinsel yönelim, engellilik");
      expect(s).toContain("ana-bacı");
      expect(s).toContain("Tehdit ve şiddet çağrısı YOK");
    }
  });

  it("süre isteyen oyuncular maç paylaşımına malzeme olur; yoksa satır da yok", () => {
    const match = story([goal(20, "home")]);
    const extra = { brawl: false, cup: false, standings: [] };
    const p = matchPostPrompt(
      match,
      { ...extra, wantsTime: [{ club: CLUB.name, players: ["Ali Yılmaz", "Veli Kaya"] }] },
      PERSONAS,
      2,
    ).prompt;
    expect(p).toContain("Süre isteyen oyuncular");
    expect(p).toContain("Kuzey Spor: Ali Yılmaz, Veli Kaya");
    for (const none of [extra, { ...extra, wantsTime: [] }]) {
      expect(matchPostPrompt(match, none, PERSONAS, 2).prompt).not.toContain("Süre isteyen");
    }
  });

  it("takas ve puan tablosu yalnızca verilen bilgiyle", () => {
    const trade = tradePostPrompt(
      {
        from: CLUB.name,
        to: OTHER.name,
        toReceiver: [{ name: "Ali Yılmaz", position: "ST", age: 24 }],
        toProposer: [],
        money: { amount: 2_500_000, payer: OTHER.name },
      },
      PERSONAS,
      2,
    );
    expect(trade.prompt).toBe(
      [
        "Takas: Kuzey Spor ile Güney Gücü anlaştı.",
        "Kuzey Spor → Güney Gücü: Ali Yılmaz (santrfor, 24 yaşında)",
        "Para: 2,5 milyon € (Güney Gücü öder).",
      ].join("\n"),
    );
    const table = tablePostPrompt(
      {
        season: 1,
        round: 4,
        results: [{ home: CLUB.name, away: OTHER.name, score: { home: 2, away: 0 } }],
        table: [
          {
            position: 1,
            club: CLUB.name,
            played: 4,
            points: 12,
            goalDifference: 7,
            form: ["W", "W"],
          },
          { position: 2, club: OTHER.name, played: 4, points: 0, goalDifference: -7, form: ["L"] },
        ],
      },
      PERSONAS,
      3,
    );
    expect(table.system).toContain("lakap");
    expect(table.prompt).toContain("1. Kuzey Spor: 4 maç, 12 puan, averaj +7, form GG");
    expect(table.prompt).toContain("- Kuzey Spor 2-0 Güney Gücü");
  });

  it("rekor paylaşımı haberin metninden; birden çok rekor tek paylaşımda", () => {
    const one = recordPostPrompt(
      [{ label: "En farklı galibiyet", text: "Lig rekoru kırıldı!\n  Kuzey Spor, 6 fark." }],
      PERSONAS,
      2,
    );
    expect(one.system).toContain("rekor kırıldı");
    expect(one.prompt).toBe(
      [
        "Kırılan lig rekoru:",
        "- En farklı galibiyet: Lig rekoru kırıldı! Kuzey Spor, 6 fark.",
      ].join("\n"),
    );
    const two = recordPostPrompt(
      [
        { label: "En gollü maç", text: "9 gol." },
        { label: "Bir maçta en çok gol", text: "x".repeat(1000) },
      ],
      PERSONAS,
      2,
    );
    expect(two.prompt.split("\n")[0]).toBe("Kırılan lig rekorları:");
    expect(two.prompt.length).toBeLessThan(600);
  });

  it("sezon hedefi: tutmayanlar önce, her hedef ölçüsü ve sonucuyla", () => {
    const p = seasonGoalPostPrompt(
      2,
      [
        {
          club: "Kuzey Spor",
          kind: "topThird",
          achieved: false,
          progress: { kind: "topThird", position: 9, target: 4, clubs: 12 },
        },
        {
          club: "Güney Gücü",
          kind: "cup",
          achieved: false,
          progress: { kind: "cup", round: null, target: "semiFinal", eliminated: true },
        },
        {
          club: "Batı FK",
          kind: "youth",
          achieved: true,
          progress: { kind: "youth", minutes: 1450, target: 1200, maxAge: 21 },
        },
        { club: "Doğu SK", kind: "cup", achieved: false, progress: null },
      ],
      PERSONAS,
      2,
    );
    expect(p.system).toContain("Sezon bitti");
    expect(p.system).toContain("Menajerin adını değil kulübünü yaz");
    expect(p.prompt).toBe(
      [
        "2. sezonun hedefleri.",
        "Tutturamayanlar:",
        "- Kuzey Spor: Üst sıra hedefi (ligi ilk 4'te bitirmek) tutmadı: ligi 9. bitirdi (12 kulüp).",
        "- Güney Gücü: Kupa hedefi (kupada yarı final) tutmadı: kupada tur göremedi.",
        "- Doğu SK: Kupa hedefi tutmadı.",
        "Tutturanlar:",
        "- Batı FK: Gençlik hedefi (21 yaş ve altı oyunculara ligde toplam 1200 dakika) tuttu: gençler 1450 dakika oynadı.",
      ].join("\n"),
    );
    const cup = seasonGoalPostPrompt(
      2,
      [
        {
          club: "Kuzey Spor",
          kind: "cup",
          achieved: false,
          progress: { kind: "cup", round: "quarterFinal", target: "semiFinal", eliminated: true },
        },
      ],
      PERSONAS,
      2,
    );
    expect(cup.prompt).toContain("kupada çeyrek final turuna kadar gitti.");
    expect(cup.prompt).not.toContain("Tutturanlar:");
  });
});

describe("yanıtın doğrulanması", () => {
  const accounts = new Map([
    ["h1", "abi"],
    ["h2", "caps"],
    ["h3", `fan:${CLUB.id}`],
  ]);

  it("paylaşım ve yorumlar hesap anahtarına çevrilir; bilinmeyen hesap atılır", () => {
    const text =
      "```json\n" +
      JSON.stringify({
        post: { account: "h1", text: "  ULAN   oğlum ne maçtı!  " },
        replies: [
          { account: "h2", text: "Yine aynı film." },
          { account: "h9", text: "Ben yokum aslında." },
          { account: "h3", text: "" },
          { text: "hesapsız" },
          { account: "h3", text: "Bu sene farklı lan." },
          { account: "h2", text: "Fazlası." },
        ],
      }) +
      "\n```";
    expect(parseFeed(text, accounts, 2)).toEqual({
      post: { accountKey: "abi", text: "ULAN oğlum ne maçtı!" },
      replies: [
        { accountKey: "caps", text: "Yine aynı film." },
        { accountKey: `fan:${CLUB.id}`, text: "Bu sene farklı lan." },
      ],
    });
  });

  it("geçersiz paylaşım null; uzun metin kesilir", () => {
    expect(parseFeed("bir şey yazamadım", accounts, 3)).toBeNull();
    expect(parseFeed('{"post":{"account":"h7","text":"x"}}', accounts, 3)).toBeNull();
    expect(parseFeed('{"post":{"account":"h1","text":"   "}}', accounts, 3)).toBeNull();
    const long = parseFeed(
      JSON.stringify({ post: { account: "h1", text: "a".repeat(400) } }),
      accounts,
      3,
    )!;
    expect(long.post.text).toHaveLength(FEED_TEXT_MAX);
    expect(long.post.text.endsWith("…")).toBe(true);
    expect(long.replies).toEqual([]);
  });
});
