import {
  FORMATION_LAYOUTS,
  MAX_OPPONENT_INSTRUCTIONS,
  type Formation,
  POSITION_LABELS,
  type NextOpponent,
  type OpponentInstruction,
  type PlayerPublic,
  type PlayStyleOptions,
  type Position,
} from "@kagz/shared";
import {
  playerInstruction,
  setOpponentInstructions,
  setPack3Pick,
  setPlayerInstruction,
  type LineupDraft,
  type PlayStyleKey,
} from "./lineup-editor";
import { ChoiceGroup } from "./TacticOptionsEditor";

/**
 * Ek taktik seçenekleri, paket 3 (GAME_DESIGN › Paket 3 ayrıntıları): oyun tarzı talimatları,
 * hedef forvet, çift markaj, oyuncu ve rakip talimatları. İlk değer varsayılandır (talimat yok).
 */
type PlayStyleChoice<K extends PlayStyleKey> = {
  value: PlayStyleOptions[K];
  label: string;
  hint: string;
};
const ps = <K extends PlayStyleKey>(key: K, label: string, choices: PlayStyleChoice<K>[]) => ({
  key,
  label,
  choices,
});

export const PLAY_STYLE_GROUPS = [
  {
    title: "Hücum",
    options: [
      ps("shooting", "Şut tercihi", [
        { value: "balanced", label: "Dengeli", hint: "Oyuncular duruma göre şut çeker." },
        {
          value: "early",
          label: "Gördüğün yerde vur",
          hint: "İyi şutçularla ve kalabalık savunmaya karşı etkili. Bedeli: düşük olasılıklı çok şut, top kaybı.",
        },
        {
          value: "patient",
          label: "Sabırlı",
          hint: "Daha iyi pozisyon beklenir; şut sayısı azalır.",
        },
      ]),
      ps("crossType", "Orta tipi", [
        { value: "mixed", label: "Karışık", hint: "Orta duruma göre yapılır." },
        {
          value: "early",
          label: "Erken",
          hint: "Hızlı forvetle etkili. Bedeli: erken orta daha isabetsiz.",
        },
        {
          value: "byline",
          label: "Çizgiye in",
          hint: "Kanat çizgiye kadar iner. Bedeli: atak yavaşlar, savunma yerleşir.",
        },
        {
          value: "lowCross",
          label: "Yerden kes",
          hint: "Kısa forvetle etkili; top yerden ceza sahasına kesilir.",
        },
      ]),
      ps("fullBackRuns", "Bek bindirmesi", [
        { value: "balanced", label: "Dengeli", hint: "Bekler duruma göre hücuma çıkar." },
        {
          value: "overlap",
          label: "Bindir",
          hint: "Dar savunan rakibe karşı kanatta sayı üstünlüğü. Bedeli: arkada kontra boşluğu.",
        },
        {
          value: "underlap",
          label: "İçe kat et",
          hint: "Bekler içeriden koşar, orta sahaya destek olur. Bedeli: arkada kontra boşluğu.",
        },
        {
          value: "stay",
          label: "Yerinde kal",
          hint: "Bekler savunmada kalır; kanattan hücum zayıflar.",
        },
      ]),
      ps("targetForward", "Hedef forvete oyna", [
        { value: false, label: "Hayır", hint: "Toplar forvetlere eşit dağılır." },
        {
          value: true,
          label: "Evet",
          hint: "Güçlü, uzun forvetle etkili. Bedeli: oyun tek kanala bağlı kalır.",
        },
      ]),
      ps("dribbling", "Çalım", [
        { value: "balanced", label: "Dengeli", hint: "Oyuncular duruma göre çalım dener." },
        {
          value: "free",
          label: "Serbest",
          hint: "Çalımcı kanatlarla, yavaş beklere karşı etkili. Bedeli: top kaybı ve kontra.",
        },
        { value: "less", label: "Az", hint: "Top pasla taşınır; top kaybı azalır." },
      ]),
    ],
  },
  {
    title: "Savunma",
    options: [
      ps("pressDirection", "Pres yönü", [
        { value: "balanced", label: "Dengeli", hint: "Pres yönü duruma göre." },
        {
          value: "inside",
          label: "İçe zorla",
          hint: "Orta sahası zayıf rakibe karşı etkili. Bedeli: yanlış yön rakibin gücüne oynatır.",
        },
        {
          value: "outside",
          label: "Kanada zorla",
          hint: "Kanatları zayıf rakibe karşı etkili. Bedeli: yanlış yön rakibin gücüne oynatır.",
        },
      ]),
      ps("defensiveWidth", "Savunma genişliği", [
        { value: "normal", label: "Normal", hint: "Savunma olağan genişlikte." },
        {
          value: "narrow",
          label: "Dar",
          hint: "Merkezden oynayan rakibe karşı etkili. Bedeli: ortalara açık kalırsın.",
        },
        {
          value: "wide",
          label: "Geniş",
          hint: "Kanatlar kapanır. Bedeli: ara pasları yersin.",
        },
      ]),
      ps("crossDefense", "Ortaya karşı", [
        { value: "normal", label: "Normal", hint: "Ortaya karşı özel bir talimat yok." },
        {
          value: "block",
          label: "Ortayı engelle",
          hint: "Hava gücü yüksek rakibe karşı etkili. Bedeli: bekler yorulur, çalımla geçilir.",
        },
        {
          value: "invite",
          label: "İçeri davet et",
          hint: "Orta açtırılır, merkez kapanır; havada güçlü stoperlerle ve merkezden oynayan rakibe karşı etkili. Bedeli: hava gücü yüksek rakibe karşı zayıf.",
        },
      ]),
    ],
  },
  {
    title: "Geçiş",
    options: [
      ps("keeperDistribution", "Kaleci dağıtımı", [
        { value: "balanced", label: "Dengeli", hint: "Kaleci duruma göre oyunu başlatır." },
        {
          value: "fast",
          label: "Hızlı çıkar",
          hint: "Öne çıkmış rakibe karşı kontra. Bedeli: hatalı çıkış, kondisyon.",
        },
        { value: "slow", label: "Yavaşlat", hint: "Takım yerleşene kadar oyun yavaşlar." },
      ]),
      ps("timeWasting", "Zaman geçir", [
        { value: false, label: "Hayır", hint: "Oyun olağan hızında." },
        {
          value: true,
          label: "Evet",
          hint: "Yalnızca öndeyken etkili: son dakikaları eritir. Bedeli: sarı kart, hücum durur.",
        },
      ]),
    ],
  },
] as const;

/** Dizilişte bek (LB / RB yuvası) var mı; yoksa motorda bek bindirmesinin etkisi olmaz. */
export const hasFullBacks = (formation: Formation) =>
  FORMATION_LAYOUTS[formation].some((s) => s.position === "LB" || s.position === "RB");

const NO_FULL_BACKS_NOTE = "Bu dizilişte bek yok; bek bindirmesinin etkisi olmaz.";

/** Oyun tarzı talimatları (asıl taktikte ve senaryolarda aynı bileşen). */
export function PlayStyleOptionsSet({
  prefix,
  values,
  onChange,
  formation,
}: {
  prefix: string;
  values: PlayStyleOptions;
  onChange: <K extends PlayStyleKey>(key: K, v: PlayStyleOptions[K]) => void;
  /** Talimatın oynanacağı diziliş; beksiz dizilişte bek bindirmesinin altına not düşülür. */
  formation?: Formation;
}) {
  const noFullBacks = formation !== undefined && !hasFullBacks(formation);
  return (
    <div className="flex flex-col gap-4">
      {PLAY_STYLE_GROUPS.map((g) => (
        <div key={g.title} className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-muted">{g.title}</h3>
          {g.options.map((o) => (
            <ChoiceGroup
              key={o.key}
              id={`${prefix}-ps-${o.key}`}
              label={o.label}
              choices={
                o.choices as readonly { value: string | boolean; label: string; hint: string }[]
              }
              value={values[o.key]}
              onChange={(v) => onChange(o.key, v as PlayStyleOptions[typeof o.key])}
              note={o.key === "fullBackRuns" && noFullBacks ? NO_FULL_BACKS_NOTE : undefined}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-surface px-2 text-sm";

function usePlayerName(players: PlayerPublic[]) {
  const byId = new Map(players.map((p) => [p.id, p]));
  return (id: string) => {
    const p = byId.get(id);
    return p ? `${p.shirtNumber ?? "–"} ${p.firstName} ${p.lastName} (${p.position})` : "?";
  };
}

/** Hedef forvet: ilk 11'deki forvet yuvalarından; seçilmezse motor seçer. */
export function TargetForwardPicker({
  draft,
  players,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  onChange: (next: LineupDraft) => void;
}) {
  const name = usePlayerName(players);
  const forwards = FORMATION_LAYOUTS[draft.formation].flatMap((slot, i) => {
    const id = draft.slots[i];
    return slot.position === "ST" && id ? [id] : [];
  });
  const value = draft.rest.targetForwardId;
  const gone = value !== undefined && !forwards.includes(value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="target-forward" className="text-sm font-medium">
        Hedef forvet
      </label>
      <select
        id="target-forward"
        value={gone ? "" : (value ?? "")}
        onChange={(e) =>
          onChange(setPack3Pick(draft, "targetForwardId", e.target.value || undefined))
        }
        className={selectClass}
      >
        <option value="">Motor seçsin</option>
        {forwards.map((id) => (
          <option key={id} value={id}>
            {name(id)}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted">
        {gone
          ? "Seçtiğin oyuncu artık forvet yuvasında değil; motor en iyi kafa vuran forveti alır."
          : "Seçmezsen motor en iyi kafa vuran forveti alır."}
      </p>
    </div>
  );
}

/** Rakibin görünen ilk 11'inden seçim listesi (çift markaj ve rakip talimatları için). */
function OpponentSelect({
  id,
  label,
  opponent,
  value,
  exclude = [],
  emptyLabel,
  onChange,
}: {
  id: string;
  label: string;
  opponent: NextOpponent | null | undefined;
  value: string | undefined;
  exclude?: (string | undefined)[];
  emptyLabel: string;
  onChange: (playerId: string | undefined) => void;
}) {
  const starters = (opponent?.lineup?.starters ?? []).filter(
    (s) => s.playerId === value || !exclude.includes(s.playerId),
  );
  const missing = value !== undefined && !starters.some((s) => s.playerId === value);
  return (
    <select
      id={id}
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || undefined)}
      disabled={starters.length === 0 && !value}
      className={selectClass}
    >
      <option value="">{emptyLabel}</option>
      {starters.map((s) => (
        <option key={s.playerId} value={s.playerId}>
          {s.shirtNumber !== null ? `${s.shirtNumber} · ` : ""}
          {s.name} ({POSITION_LABELS[s.position as Position] ?? s.position})
        </option>
      ))}
      {missing && <option value={value}>Seçili oyuncu (rakip ilk 11'inde değil)</option>}
    </select>
  );
}

/** Çift markaj: rakibin görünen ilk 11'inden, yakın markajdakinden farklı bir oyuncu. */
export function DoubleMarkingPicker({
  draft,
  opponent,
  onChange,
}: {
  draft: LineupDraft;
  opponent: NextOpponent | null | undefined;
  onChange: (next: LineupDraft) => void;
}) {
  const visible = (opponent?.lineup?.starters.length ?? 0) > 0;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="double-marking" className="text-sm font-medium">
        Çift markaj
      </label>
      <OpponentSelect
        id="double-marking"
        label="Çift markaj"
        opponent={opponent}
        value={draft.rest.doubleMarking}
        exclude={[draft.rest.tightMarking]}
        emptyLabel="Yok"
        onChange={(id) => onChange(setPack3Pick(draft, "doubleMarking", id))}
      />
      <p className="text-xs text-muted">
        {visible
          ? "Çok güçlü tek bir rakip oyuncuyu iki kişi tutar. Bedeli: başka bir rakip boş kalır. Yakın markajdaki oyuncu seçilemez."
          : "Rakibin ilk 11'i henüz görünmüyor; görününce buradan seçebilirsin."}
      </p>
    </div>
  );
}

const POSITIONING = [
  { value: "", label: "Normal" },
  { value: "getForward", label: "İleri çık" },
  { value: "holdPosition", label: "Yerinde kal" },
] as const;
const FOCUS = [
  { value: "", label: "Normal" },
  { value: "shootMore", label: "Daha çok şut" },
  { value: "passMore", label: "Daha çok pas" },
] as const;

/**
 * Kendi oyuncularına talimat: ilk 11'den, kaleci hariç. Senaryoya göre değişmez; oyuna sonradan
 * giren oyuncu talimatsız oynar. Serbest dolaş takımda en fazla 1 oyuncuda.
 */
export function PlayerInstructionsEditor({
  draft,
  players,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  onChange: (next: LineupDraft) => void;
}) {
  const name = usePlayerName(players);
  const outfield = draft.slots.slice(1).filter((id): id is string => !!id);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {outfield.map((id) => {
          const ins = playerInstruction(draft, id);
          const label = name(id);
          return (
            <li
              key={id}
              className="flex flex-col gap-2 border-b border-border/50 pb-3 last:border-0"
            >
              <span className="text-sm font-medium">{label}</span>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label={`${label}: konum`}
                  value={ins.positioning ?? ""}
                  onChange={(e) =>
                    onChange(
                      setPlayerInstruction(draft, id, {
                        positioning: (e.target.value || undefined) as typeof ins.positioning,
                      }),
                    )
                  }
                  className={selectClass}
                >
                  {POSITIONING.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value ? o.label : "Konum: normal"}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`${label}: oyun tarzı`}
                  value={ins.focus ?? ""}
                  onChange={(e) =>
                    onChange(
                      setPlayerInstruction(draft, id, {
                        focus: (e.target.value || undefined) as typeof ins.focus,
                      }),
                    )
                  }
                  className={selectClass}
                >
                  {FOCUS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value ? o.label : "Tarz: normal"}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={!!ins.freeRole}
                  onChange={(e) =>
                    onChange(
                      setPlayerInstruction(draft, id, {
                        freeRole: e.target.checked ? true : undefined,
                      }),
                    )
                  }
                />
                Serbest dolaş
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">
        İleri çık: hücumcu bek, gol atan orta saha; bedeli arkasında boşluk. Yerinde kal: hemen
        ileri oynayan rakibe karşı; bedeli hücuma katkı azalır. Daha çok şut ya da pas: oyuncunun
        güçlü yanını kullanır, zayıf yanını kullanmaz olur. Serbest dolaş: yaratıcı yıldız için,
        takım düzeni bozulur; takımda en fazla 1 oyuncu. Oyuna sonradan giren oyuncu talimatsız
        oynar.
      </p>
    </div>
  );
}

const ACTIONS: { value: OpponentInstruction["action"]; label: string }[] = [
  { value: "hardTackle", label: "Sert gir" },
  { value: "press", label: "Pres yap" },
];

/** Rakip oyunculara talimat: rakibin görünen ilk 11'inden en fazla 2 oyuncu. */
export function OpponentInstructionsEditor({
  draft,
  opponent,
  onChange,
}: {
  draft: LineupDraft;
  opponent: NextOpponent | null | undefined;
  onChange: (next: LineupDraft) => void;
}) {
  const list = draft.rest.opponentInstructions ?? [];
  const visible = (opponent?.lineup?.starters.length ?? 0) > 0;
  const rows = Array.from({ length: MAX_OPPONENT_INSTRUCTIONS }, (_, i) => list[i]);
  const update = (i: number, row: OpponentInstruction | undefined) => {
    const next = rows.map((r, j) => (j === i ? row : r)).filter((r) => r !== undefined);
    onChange(setOpponentInstructions(draft, next));
  };
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
          <OpponentSelect
            id={`opp-ins-${i}`}
            label={`Rakip oyuncu ${i + 1}`}
            opponent={opponent}
            value={row?.playerId}
            exclude={rows.map((r) => r?.playerId)}
            emptyLabel="Yok"
            onChange={(id) =>
              update(i, id ? { playerId: id, action: row?.action ?? "press" } : undefined)
            }
          />
          <select
            aria-label={`Rakip oyuncu ${i + 1}: talimat`}
            value={row?.action ?? "press"}
            disabled={!row}
            onChange={(e) =>
              row && update(i, { ...row, action: e.target.value as OpponentInstruction["action"] })
            }
            className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
          >
            {ACTIONS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
      ))}
      <p className="text-xs text-muted">
        {visible
          ? "Sert gir: soğukkanlılığı zayıf rakibe karşı; bedeli kart. Pres yap: kondisyonu zayıf rakibe karşı; bedeli pres yapan yorulur. Oyuncu maçta oynamazsa etkisi olmaz."
          : "Rakibin ilk 11'i henüz görünmüyor; görününce buradan seçebilirsin."}
      </p>
    </div>
  );
}
