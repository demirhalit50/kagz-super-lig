import {
  DECOR_BASIC_BANNER_ID,
  DECOR_CUSTOM_BANNER_ID,
  DECOR_PLACES,
  DEFAULT_DECOR_RIGHTS,
  EMPTY_MATCH_DECOR,
  SAMPLE_MATCH_DECOR,
  decorItemById,
  decorKindOf,
  decorProblem,
  openDecorPlaces,
  type DecorRules,
  type MatchDecor,
  type StadiumDecor,
  type StadiumDecorStatus,
} from "@kagz/shared";

/**
 * Mock stadyum süsleri (gerçekte sunucu `social/stadium-decor.ts`). Sahiplik kozmetik mock'unun
 * sahiplik listesinden gelir; görsel yalnızca veri adresi olarak tutulur.
 */

const decors = new Map<string, StadiumDecor>();
const images = new Map<string, string>();

export const resetStadiumDecor = () => {
  decors.clear();
  images.clear();
};

type Fail = { ok: false; status: number; code: string; message: string };

export const decorRulesFrom = (num: (key: string) => number): DecorRules => ({
  bannerMaxLength: num("market.bannerMaxLength") || 40,
  boardMaxLength: num("decor.boardMaxLength") || 36,
  prices: {
    common: num("market.priceCommon"),
    select: num("market.priceSelect"),
    rare: num("market.priceRare"),
    legendary: num("market.priceLegendary"),
    epic: num("market.priceEpic"),
  },
  rightsTable: DEFAULT_DECOR_RIGHTS,
});

export function decorStatus(
  clubId: string,
  level: number,
  owned: ReadonlySet<string>,
  rules: DecorRules,
  balance: number,
): StadiumDecorStatus {
  const rights = rules.rightsTable.levels[level - 1]!;
  const open = openDecorPlaces(rights);
  const decor = decors.get(clubId) ?? {};
  return {
    level,
    rights,
    decor,
    closed: DECOR_PLACES.filter((p) => decor[p] && !open.includes(p)),
    owned: [DECOR_BASIC_BANNER_ID, ...[...owned].filter((id) => decorItemById(id))],
    customBannerUrl: images.get(clubId) ?? null,
    rules,
    balance,
  };
}

export function saveDecor(
  clubId: string,
  level: number,
  owned: ReadonlySet<string>,
  rules: DecorRules,
  decor: StadiumDecor,
): { ok: true } | Fail {
  const clean: StadiumDecor = {};
  for (const place of DECOR_PLACES) {
    const e = decor[place];
    if (!e) continue;
    const text = e.text?.trim() || null;
    clean[place] = { itemId: e.itemId, text: decorKindOf(place) === "show" ? null : text };
  }
  const stored = decors.get(clubId) ?? {};
  const open = [
    ...openDecorPlaces(rules.rightsTable.levels[level - 1]!),
    ...DECOR_PLACES.filter(
      (p) => clean[p] && stored[p]?.itemId === clean[p].itemId && stored[p].text === clean[p].text,
    ),
  ];
  const problem = decorProblem(clean, {
    open,
    owned: new Set([DECOR_BASIC_BANNER_ID, ...owned]),
    rules,
  });
  if (problem) {
    const status = ["not_owned", "place_locked"].includes(problem.code) ? 409 : 400;
    return { ok: false, status, code: problem.code, message: problem.message };
  }
  decors.set(clubId, clean);
  return { ok: true };
}

export function uploadImage(
  clubId: string,
  owned: ReadonlySet<string>,
  mime: string,
  base64: string,
): { ok: true } | Fail {
  if (!owned.has(DECOR_CUSTOM_BANNER_ID)) {
    return {
      ok: false,
      status: 409,
      code: "not_owned",
      message: "Görsel yüklemek için önce özel pankartı almalısın",
    };
  }
  images.set(clubId, `data:${mime};base64,${base64}`);
  return { ok: true };
}

/**
 * Maçın süsleri: mock'ta donmuş kopya yok; ev sahibi mock kulübü süslediyse onun süsü, yoksa
 * örnek veri (3D'de görünsün diye).
 */
export function matchDecor(homeClubId: string, awayClubId: string): MatchDecor {
  const home = decors.get(homeClubId);
  const away = decors.get(awayClubId);
  if (!home && !away) {
    return {
      home: { ...SAMPLE_MATCH_DECOR.home!, clubId: homeClubId },
      away: { ...SAMPLE_MATCH_DECOR.away!, clubId: awayClubId },
    };
  }
  const side = (clubId: string, decor: StadiumDecor | undefined) =>
    decor && Object.keys(decor).length
      ? { clubId, decor, customBannerUrl: images.get(clubId) ?? null }
      : null;
  return { ...EMPTY_MATCH_DECOR, home: side(homeClubId, home), away: side(awayClubId, away) };
}

/** Admin silme: önceki değeri döner (işlem kaydı için); yoksa null. */
export function clearDecor(clubId: string, target: string): unknown {
  if (target === "image") {
    if (!images.has(clubId)) return null;
    images.delete(clubId);
    return { image: true };
  }
  const decor = decors.get(clubId) ?? {};
  const place = DECOR_PLACES.find((p) => p === target);
  const entry = place ? decor[place] : undefined;
  if (!place || !entry?.text) return null;
  decors.set(clubId, { ...decor, [place]: { ...entry, text: null } });
  return { place, text: entry.text };
}
