import {
  ATTRIBUTE_LABELS,
  GOALKEEPING_ATTRIBUTES,
  MENTAL_ATTRIBUTES,
  PHYSICAL_ATTRIBUTES,
  POSITION_LABELS,
  TECHNICAL_ATTRIBUTES,
  attributeTrainingDays,
  attributeValue,
  type AttributeKey,
  type AttributeTraining,
  type AttributeTrainingProgram,
  type PlayerPublic,
} from "@kagz/shared";
import { Minus, Plus, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  useAttributeTraining,
  useCancelAttributeTraining,
  useClub,
  useSaveAttributeTraining,
  useYouthSquad,
} from "@/hooks/queries";
import { displayAttribute } from "@/lib/attribute-scale";

const GROUPS: { label: string; keys: readonly AttributeKey[] }[] = [
  { label: "Teknik", keys: TECHNICAL_ATTRIBUTES },
  { label: "Zihinsel", keys: MENTAL_ATTRIBUTES },
  { label: "Fiziksel", keys: PHYSICAL_ATTRIBUTES },
  { label: "Kalecilik", keys: GOALKEEPING_ATTRIBUTES },
];

/** Oyuncunun çalışabileceği özellikler: saha oyuncusu kalecilik çalışmaz, 20'deki özellik dolu. */
export function trainableGroups(p: PlayerPublic) {
  return GROUPS.filter((g) => p.position === "GK" || g.keys !== GOALKEEPING_ATTRIBUTES)
    .map((g) => ({ ...g, keys: g.keys.filter((k) => attributeValue(p.attributes, k) < 20) }))
    .filter((g) => g.keys.length > 0);
}

/**
 * Oyuncunun gücü ve potansiyeli (kullanıcı isteği, 2026-12-08): MY ve profildeki potansiyel
 * aralığı. Gizli potansiyel değil, açık aralıktır.
 */
export const abilityLabel = (p: PlayerPublic) =>
  `MY ${p.currentAbility} · PO ${p.potentialRange.min}–${p.potentialRange.max}`;

/** Kullanılan ve boşta puan, boş yer. */
export function trainingBudget(t: AttributeTraining) {
  const used = t.programs.reduce((s, p) => s + p.points, 0);
  return { used, free: Math.max(0, t.points - used), slots: t.maxPlayers - t.programs.length };
}

const selectClass =
  "min-h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-foreground";

function ProgramCard({
  program,
  player,
  free,
  busy,
  onPoints,
  onCancel,
}: {
  program: AttributeTrainingProgram;
  /** Kadrodaki ya da PAF'taki hali (MY ve potansiyel aralığı için); bulunamazsa gösterilmez. */
  player: PlayerPublic | undefined;
  free: number;
  busy: boolean;
  onPoints: (points: number) => void;
  onCancel: () => void;
}) {
  const percent = Math.round(program.progress * 100);
  // Artış gün gün gelir (GAME_DESIGN › Özellik antrenmanı): `value` antrenman sürerken yükselir;
  // antrenmanın şimdiye kadar verdiği ekran puanı ilerlemeden hesaplanır.
  const gained = Math.floor(displayAttribute(1) * program.progress + 1e-9);
  const name = `${program.firstName} ${program.lastName}`;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
      <div className="flex items-start gap-2">
        <Link to={`/players/${program.playerId}`} className="min-w-0 flex-1">
          <span className="font-semibold">{name}</span>{" "}
          <span className="text-xs text-muted">
            {POSITION_LABELS[program.position]}
            {program.squad === "paf" ? " · PAF" : ""}
            {player && <span className="tabular-nums"> · {abilityLabel(player)}</span>}
          </span>
          <span className="block text-sm">
            {ATTRIBUTE_LABELS[program.attribute]}{" "}
            <span className="tabular-nums">{displayAttribute(program.value)}</span>{" "}
            <span className="tabular-nums text-muted">
              (bu turda +{gained}/+{displayAttribute(1)})
            </span>
          </span>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-label={`${name} antrenmanını bitir`}
          disabled={busy}
          onClick={onCancel}
        >
          <X />
        </Button>
      </div>
      <div
        role="progressbar"
        aria-label={`${name}: ${ATTRIBUTE_LABELS[program.attribute]} ilerlemesi`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div className="h-full rounded-full bg-home" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">
          %{percent} · sıradaki +{displayAttribute(1)} için {program.daysLeft} gün
        </span>
        <div className="flex items-center gap-1" role="group" aria-label={`${name} puanı`}>
          <Button
            variant="outline"
            size="icon"
            aria-label="Puanı azalt"
            disabled={busy || program.points <= 1}
            onClick={() => onPoints(program.points - 1)}
          >
            <Minus />
          </Button>
          <span className="w-14 text-center text-sm tabular-nums" aria-live="polite">
            {program.points} puan
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Puanı artır"
            disabled={busy || free <= 0}
            onClick={() => onPoints(program.points + 1)}
          >
            <Plus />
          </Button>
        </div>
      </div>
    </li>
  );
}

function AddProgram({
  training,
  candidates,
  free,
  busy,
  onStart,
}: {
  training: AttributeTraining;
  candidates: { player: PlayerPublic; paf: boolean }[];
  free: number;
  busy: boolean;
  onStart: (v: { playerId: string; attribute: AttributeKey; points: number }) => void;
}) {
  const [playerId, setPlayerId] = useState("");
  const [attribute, setAttribute] = useState<AttributeKey | "">("");
  const [points, setPoints] = useState(free);
  const player = candidates.find((c) => c.player.id === playerId)?.player;
  const groups = player ? trainableGroups(player) : [];
  const chosen = Math.min(points, free);
  const first = candidates.filter((c) => !c.paf);
  const paf = candidates.filter((c) => c.paf);
  const option = (c: { player: PlayerPublic }) => (
    <option key={c.player.id} value={c.player.id}>
      {c.player.firstName} {c.player.lastName} ({POSITION_LABELS[c.player.position]}, {c.player.age}
      ) · {abilityLabel(c.player)}
    </option>
  );
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-dashed border-border p-3"
      aria-label="Özellik antrenmanı başlat"
      onSubmit={(e) => {
        e.preventDefault();
        if (!player || !attribute) return;
        onStart({ playerId: player.id, attribute, points: chosen });
        setPlayerId("");
        setAttribute("");
      }}
    >
      <select
        aria-label="Oyuncu"
        className={selectClass}
        value={playerId}
        onChange={(e) => {
          setPlayerId(e.target.value);
          setAttribute("");
        }}
      >
        <option value="">Oyuncu seç</option>
        <optgroup label="A takım">{first.map(option)}</optgroup>
        {paf.length > 0 && <optgroup label="PAF">{paf.map(option)}</optgroup>}
      </select>
      {player && (
        <p className="text-sm text-muted" aria-live="polite">
          MY{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {player.currentAbility}
          </span>{" "}
          · Potansiyel{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {player.potentialRange.min}–{player.potentialRange.max}
          </span>
        </p>
      )}
      <select
        aria-label="Özellik"
        className={selectClass}
        value={attribute}
        disabled={!player}
        onChange={(e) => setAttribute(e.target.value as AttributeKey)}
      >
        <option value="">Özellik seç</option>
        {player &&
          groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.keys.map((k) => (
                <option key={k} value={k}>
                  {ATTRIBUTE_LABELS[k]} ({displayAttribute(attributeValue(player.attributes, k))})
                </option>
              ))}
            </optgroup>
          ))}
      </select>
      <select
        aria-label="Puan"
        className={selectClass}
        value={chosen}
        onChange={(e) => setPoints(Number(e.target.value))}
      >
        {Array.from({ length: free }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n} puan · {attributeTrainingDays(n, training.points, training.daysAtFullPoints)} günde
            +{displayAttribute(1)}
          </option>
        ))}
      </select>
      <Button type="submit" disabled={busy || !player || !attribute}>
        Başlat
      </Button>
    </form>
  );
}

/**
 * Özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı): kulübün antrenman puanlarını en çok 3
 * oyuncuya dağıtır; her oyuncu tek özellik çalışır. Antrenman her +5'ten sonra kendiliğinden sürer;
 * özellik 20'ye ya da potansiyel sınırına varınca biter ve puanlar geri gelir.
 */
export function AttributeTrainingSection({ clubId }: { clubId: string }) {
  const training = useAttributeTraining(clubId);
  const club = useClub(clubId);
  const youth = useYouthSquad(clubId);
  const save = useSaveAttributeTraining(clubId);
  const cancel = useCancelAttributeTraining(clubId);
  const t = training.data;
  const busy = save.isPending || cancel.isPending;
  const error = save.error ?? cancel.error;

  const inTraining = new Set(t?.programs.map((p) => p.playerId));
  const squad = [
    ...(club.data?.players ?? []).map((player) => ({ player, paf: false })),
    ...(youth.data?.players ?? []).map((y) => ({ player: y.player, paf: true })),
  ];
  const byId = new Map(squad.map((c) => [c.player.id, c.player]));
  const candidates = squad.filter(
    (c) => !inTraining.has(c.player.id) && trainableGroups(c.player).length > 0,
  );

  return (
    <section aria-labelledby="attribute-training-title" className="flex flex-col gap-2">
      <h2 id="attribute-training-title" className="font-display text-base font-semibold">
        Özellik antrenmanı
      </h2>
      {training.isLoading ? (
        <p className="text-sm text-muted">Yükleniyor…</p>
      ) : !t ? (
        <p className="text-sm text-muted">Özellik antrenmanı şu an alınamadı.</p>
      ) : (
        (() => {
          const { free, slots } = trainingBudget(t);
          return (
            <>
              <p className="text-sm text-muted">
                {t.points} antrenman puanını en çok {t.maxPlayers} oyuncuya dağıt; her oyuncu tek
                bir özellik çalışır. Bütün puanlarla özellik {t.daysAtFullPoints} antrenman gününde
                +{displayAttribute(1)} artar, puan azaldıkça süre uzar. Artış her sabah azar azar
                gelir (sezon başlamadan da). Antrenman sen bitirene kadar aynı özellikte sürer;
                özellik {displayAttribute(20)}'e ya da oyuncunun potansiyel sınırına varınca
                kendiliğinden biter ve puanlar geri gelir. Yarıda bitirirsen gelen puanlar oyuncuda
                kalır.
              </p>
              <p className="text-sm font-medium" aria-live="polite">
                Boşta {free}/{t.points} puan · {t.programs.length}/{t.maxPlayers} oyuncu
              </p>
              {t.programs.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {t.programs.map((p) => (
                    <ProgramCard
                      key={p.playerId}
                      program={p}
                      player={byId.get(p.playerId)}
                      free={free}
                      busy={busy}
                      onPoints={(points) =>
                        save.mutate({ playerId: p.playerId, attribute: p.attribute, points })
                      }
                      onCancel={() => cancel.mutate(p.playerId)}
                    />
                  ))}
                </ul>
              )}
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error.message || "Kaydedilemedi. Biraz sonra tekrar dene."}
                </p>
              )}
              {slots > 0 && free > 0 ? (
                <AddProgram
                  key={`${t.programs.length}-${free}`}
                  training={t}
                  candidates={candidates}
                  free={free}
                  busy={busy}
                  onStart={(v) => save.mutate(v)}
                />
              ) : (
                <p className="text-sm text-muted">
                  {slots <= 0
                    ? `${t.maxPlayers} oyuncu da antrenmanda; yeni oyuncu için birini bitir.`
                    : "Bütün puanlar kullanımda; yeni oyuncu için bir antrenmanın puanını azalt."}
                </p>
              )}
              {t.recent.length > 0 && (
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold">Son sonuçlar</h3>
                  <ul className="flex flex-col gap-1 text-sm">
                    {t.recent.map((r) => (
                      <li key={`${r.playerId}-${r.attribute}-${r.day}`}>
                        {r.firstName} {r.lastName} · {ATTRIBUTE_LABELS[r.attribute]}{" "}
                        {r.outcome === "improved" ? (
                          <span className="text-success">+{displayAttribute(1)}</span>
                        ) : (
                          <span className="text-muted">sınırda, durdu</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          );
        })()
      )}
    </section>
  );
}
