import { isAvailable, unavailableText } from "@/features/squad/Availability";
import {
  ApiRequestError,
  clubKits,
  FORMATIONS,
  KIT_KIND_LABELS,
  KIT_KINDS,
  matchKits,
  type Club,
  type KitKind,
  type PlayerPublic,
  type Tactic,
  type TacticFamiliarity,
} from "@kagz/shared";
import { Save, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { PlayerKit } from "@/components/Kit";
import { Button } from "@/components/ui/button";
import {
  advancedCount,
  autoFill,
  changeFormation,
  initialDraft,
  lineupSummary,
  sameAsSaved,
  toTactic,
  type LineupDraft,
} from "@/features/tactic/lineup-editor";
import {
  familiarityMap,
  FormationFamiliarityNote,
  type FamiliarityMap,
} from "@/features/tactic/familiarity";
import { InstructionsEditor } from "@/features/tactic/InstructionsEditor";
import { LineupEditor } from "@/features/tactic/LineupEditor";
import { RolesEditor } from "@/features/tactic/RolesEditor";
import { PressSummary } from "@/features/press/PressConferenceCard";
import { NextOpponentCard, OpponentChip } from "@/features/tactic/NextOpponentCard";
import { AnalystOpponentSection } from "@/features/analyst/AnalystReports";
import { ConditionList } from "@/features/tactic/ConditionList";
import { OpponentAnalysisCard, teamComparison } from "@/features/tactic/OpponentAnalysisCard";
import { toStatusMap } from "@/features/squad/PlayerStatus";
import {
  useClub,
  useClubs,
  useMe,
  useNextOpponent,
  useOpponentAnalysis,
  usePressConference,
  useSaveTactic,
  useSquadCondition,
  useTactic,
} from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";
import { StatusLegend } from "@/features/squad/StatusLegend";

/** Kaydedince "Taktik kayıtlı." satırının ekranda sabit kaldığı süre. */
const SAVED_NOTE_MS = 2500;

const TABS = [
  { key: "lineup", label: "Dizilim" },
  { key: "roles", label: "Roller" },
  { key: "instructions", label: "Talimatlar" },
  { key: "condition", label: "Kondisyon" },
  { key: "opponent", label: "Rakip" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export function saveErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.status === 400) return "Kadroda olmayan bir oyuncu var. Sayfayı yenileyip tekrar dene.";
    if (err.status === 403) return "Yalnızca kendi kulübünün taktiğini kaydedebilirsin.";
    if (err.status === 409 || err.status === 423) return "Maç yaklaştığı için taktik kilitli.";
  }
  return "Kaydedilemedi. Biraz sonra tekrar dene.";
}

/** Taktik ekranı: dizilim (formasyon, ilk 11, yedekler), roller, talimatlar ve senaryolar. */
export function TacticPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const club = useClub(clubId);
  const tactic = useTactic(clubId);

  if (!clubId) {
    return (
      <>
        <PageTitle>Taktik</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }
  if (club.isLoading || tactic.isLoading) {
    return (
      <>
        <PageTitle>Taktik</PageTitle>
        <LoadingList rows={3} kind="pitch" />
      </>
    );
  }
  if (club.error || tactic.error) {
    return (
      <>
        <PageTitle>Taktik</PageTitle>
        <ErrorBox error={club.error ?? tactic.error} />
      </>
    );
  }
  if (!club.data) return null;

  return (
    <TacticEditor
      key={clubId}
      clubId={clubId}
      club={club.data.club}
      players={club.data.players}
      saved={tactic.data?.tactic?.tactic ?? null}
      familiarity={tactic.data?.familiarity ?? null}
    />
  );
}

/**
 * Sıradaki maçta giyilecek forma (GAME_DESIGN › Forma tasarımı › Maçta hangi forma): iç sahada
 * iç saha; deplasmanda da iç saha, iki iç saha zemini çok yakınsa deplasman. Maç yoksa iç saha.
 * Eşik burada varsayılandır; sunucu ayardaki eşiği kullanır (yalnızca önizleme).
 */
export function nextMatchKitKind(
  clubId: string,
  club: Club,
  next: { fixture: { homeClubId: string }; opponentClubId: string } | null | undefined,
  clubs: Club[] | undefined,
): KitKind {
  if (!next || next.fixture.homeClubId === clubId) return "home";
  const opponent = clubs?.find((c) => c.id === next.opponentClubId);
  if (!opponent) return "home";
  const mine = clubKits(club);
  return matchKits(clubKits(opponent), mine).away === mine.away ? "away" : "home";
}

function TacticEditor({
  clubId,
  club,
  players,
  saved,
  familiarity,
}: {
  clubId: string;
  club: Club;
  players: PlayerPublic[];
  saved: Tactic | null;
  familiarity: TacticFamiliarity | null;
}) {
  const [{ draft: initial, fromSaved }] = useState(() => initialDraft(players, saved));
  const [draft, setDraft] = useState(initial);
  const [formError, setFormError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("lineup");
  // Talimatlarda Temel / Gelişmiş görünüm; kayıtlı gelişmiş ayar varsa Gelişmiş açılır.
  const [advanced, setAdvanced] = useState(() => advancedCount(initial) > 0);
  const save = useSaveTactic(clubId);
  const status = toStatusMap(useSquadCondition(clubId).data?.players);
  const next = useNextOpponent(clubId);
  const analysis = useOpponentAnalysis(clubId);
  const opponent = useClub(analysis.data?.opponentClubId);
  const teams = useMemo(() => {
    if (!opponent.data) return null;
    const byId = new Map(players.map((p) => [p.id, p]));
    const xi = draft.slots.flatMap((id) => (id && byId.get(id) ? [byId.get(id)!] : []));
    return teamComparison(xi, opponent.data.players);
  }, [opponent.data, players, draft.slots]);
  const press = usePressConference(clubId);
  const clubs = useClubs();
  const kits = clubKits(club);
  const nextKind = nextMatchKitKind(clubId, club, next.data, clubs.data);
  const [kitChoice, setKitChoice] = useState<KitKind | null>(null);
  const kitKind = kitChoice ?? nextKind;
  const familiar = useMemo(() => familiarityMap(familiarity), [familiarity]);
  const summary = lineupSummary(draft, players, (id) => status?.[id]?.condition);
  const current = save.data?.tactic ?? saved;
  const dirty = !sameAsSaved(draft, current);

  // Kaydedince onay kısa süre ekranda sabit kalır, sonra çubuk sayfanın sonuna çekilir.
  const [savedNote, setSavedNote] = useState(false);
  useEffect(() => {
    if (!savedNote) return;
    const id = window.setTimeout(() => setSavedNote(false), SAVED_NOTE_MS);
    return () => window.clearTimeout(id);
  }, [savedNote]);

  const onSave = () => {
    const result = toTactic(draft);
    if ("error" in result) return setFormError(result.error);
    setFormError(null);
    save.mutate(result.tactic, { onSuccess: () => setSavedNote(true) });
  };

  const message = formError ?? (save.error ? saveErrorMessage(save.error) : null);
  // Çubuk yalnızca gerekince ekrana sabitlenir; taktik kayıtlıyken sahayı örtmez.
  const pinned = dirty || save.isPending || !!message || savedNote;

  const unsavedNote = !fromSaved && !save.isSuccess && (
    <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted">
      Henüz kayıtlı taktiğin yok; maçta otomatik dizilim oynar. Bu öneriyi düzenleyip
      kaydedebilirsin.
    </p>
  );

  return (
    <div className="flex flex-col gap-2 md:gap-4">
      {/* Telefonda saha ilk ekrana sığsın diye başlık, sekmeler ve formasyon sıkı dizilir. */}
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h1 className="text-xl font-bold md:text-2xl">Taktik</h1>
        {next.data && (
          <OpponentChip
            clubId={clubId}
            next={next.data}
            clubs={clubs.data}
            onOpen={() => setTab("opponent")}
          />
        )}
      </div>

      <div
        role="tablist"
        aria-label="Taktik bölümleri"
        className="grid grid-cols-5 gap-1 rounded-lg bg-surface p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`panel-${t.key}`}
            onClick={() => setTab(t.key)}
            className={cn(
              "min-h-11 min-w-0 rounded-md px-0.5 text-xs font-medium sm:text-sm",
              tab === t.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "lineup" && (
          <div className="flex flex-col gap-2 md:gap-3">
            <div className="flex items-center gap-2">
              <FormationPicker
                value={draft.formation}
                familiarity={familiar}
                onChange={(f) => setDraft(changeFormation(draft, f, players))}
              />
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                onClick={() =>
                  setDraft(
                    autoFill(players, draft.formation, draft.rest, (id) => status?.[id]?.condition),
                  )
                }
              >
                <Wand2 /> Otomatik doldur
              </Button>
            </div>
            <UnavailableWarning draft={draft} players={players} />
            <LineupEditor
              draft={draft}
              players={players}
              status={status}
              kit={kits[kitKind]}
              onChange={setDraft}
              belowPitch={
                <>
                  <div className="flex items-center justify-between gap-2">
                    <LineupStats summary={summary} />
                    <div
                      role="radiogroup"
                      aria-label="Sahada gösterilen forma"
                      className="flex shrink-0 gap-0.5 rounded-lg bg-surface p-0.5"
                    >
                      {KIT_KINDS.map((k) => (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={kitKind === k}
                          aria-label={`${KIT_KIND_LABELS[k]} forması${k === nextKind ? " (sıradaki maçta)" : ""}`}
                          onClick={() => setKitChoice(k)}
                          className={cn(
                            "flex size-11 items-center justify-center rounded-md",
                            kitKind === k ? "bg-surface-2 ring-1 ring-home" : "opacity-60",
                          )}
                        >
                          <PlayerKit kit={kits[k]} className="size-8 text-foreground" />
                        </button>
                      ))}
                    </div>
                  </div>
                  <FormationFamiliarityNote familiarity={familiarity} formation={draft.formation} />
                  {unsavedNote}
                </>
              }
            />
            {status && <StatusLegend className="mt-3" />}
          </div>
        )}
        {tab !== "lineup" && unsavedNote && <div className="mb-3">{unsavedNote}</div>}
        {tab === "roles" && <RolesEditor draft={draft} players={players} onChange={setDraft} />}
        {tab === "instructions" && (
          <InstructionsEditor
            draft={draft}
            players={players}
            familiarity={familiar}
            opponent={next.data}
            advanced={advanced}
            onAdvancedChange={setAdvanced}
            onChange={setDraft}
          />
        )}
        {tab === "condition" && <ConditionList players={players} draft={draft} status={status} />}
        {tab === "opponent" && (
          <div className="flex flex-col gap-4">
            {next.data && (
              <NextOpponentCard clubId={clubId} next={next.data} clubs={clubs.data} defaultOpen />
            )}
            {analysis.isSuccess && (
              <OpponentAnalysisCard analysis={analysis.data} clubs={clubs.data} teams={teams} />
            )}
            {next.data && (
              <AnalystOpponentSection
                clubId={clubId}
                opponentName={
                  clubs.data?.find((c) => c.id === next.data!.opponentClubId)?.name ?? "Rakip"
                }
                playerName={(id) => {
                  const p = opponent.data?.players.find((x) => x.id === id);
                  return p ? `${p.firstName} ${p.lastName}` : "Oyuncu";
                }}
              />
            )}
            {press.data && <PressSummary pc={press.data} />}
            {!next.data && !analysis.data && !press.data && (
              <p className="text-sm text-muted">Sıradaki maç yok; rakip bilgisi de yok.</p>
            )}
          </div>
        )}
      </div>

      {/* Kaydet çubuğu: kaydedilecek bir şey varken telefonda alt menünün hemen üstünde sabit. */}
      <div
        data-pinned={pinned || undefined}
        className={cn(
          "flex items-center gap-3 rounded-lg border border-border bg-surface/95 py-1.5 pr-1.5 pl-3 backdrop-blur",
          pinned &&
            "vv-pin sticky bottom-[calc(4rem+var(--voice-bar,0px)+env(safe-area-inset-bottom))] z-10 md:bottom-[calc(1rem+var(--voice-bar-md,0px))]",
        )}
      >
        <p
          className={cn("min-w-0 flex-1 text-sm", message ? "text-danger" : "text-muted")}
          role={message ? "alert" : "status"}
        >
          {message ??
            (save.isPending
              ? "Kaydediliyor…"
              : dirty
                ? "Kaydedilmemiş değişiklik var."
                : "Taktik kayıtlı.")}
        </p>
        <Button type="button" onClick={onSave} disabled={save.isPending || !dirty}>
          <Save /> Kaydet
        </Button>
      </div>
    </div>
  );
}

/** İlk 11'de bir sonraki maçta oynayamayacak oyuncu varsa uyarı (kilitte yeri otomatik dolar). */
function UnavailableWarning({ draft, players }: { draft: LineupDraft; players: PlayerPublic[] }) {
  const out = draft.slots
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is PlayerPublic => !!p && !isAvailable(p));
  if (out.length === 0) return null;
  return (
    <div role="status" className="rounded-lg border border-danger/50 bg-danger/10 p-3 text-sm">
      <p className="font-medium">İlk 11'de bir sonraki maçta oynayamayacak oyuncu var:</p>
      <ul className="mt-1 list-disc pl-5">
        {out.map((p) => (
          <li key={p.id}>
            {p.firstName} {p.lastName} ({unavailableText(p)})
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">
        Değiştirmezsen taktik kilitlenince yerine otomatik olarak başka bir oyuncu konur.
      </p>
    </div>
  );
}

/**
 * Formasyon seçimi: telefonda tek satır, yana kaydırılır; seçili olan görünür alana kayar. Her
 * formasyonun altında takımın onu benimseme oranı yazar.
 */
function FormationPicker({
  value,
  familiarity,
  onChange,
}: {
  value: (typeof FORMATIONS)[number];
  familiarity: FamiliarityMap;
  onChange: (f: (typeof FORMATIONS)[number]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Yalnızca yatay kaydırılır (scrollIntoView sayfayı da dikey kaydırabilirdi).
  useEffect(() => {
    const box = ref.current;
    const chip = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!box || !chip) return;
    const hidden =
      chip.offsetLeft < box.scrollLeft ||
      chip.offsetLeft + chip.offsetWidth > box.scrollLeft + box.clientWidth;
    if (hidden) box.scrollTo?.({ left: chip.offsetLeft - 8 });
  }, [value]);
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label="Formasyon"
      className="relative flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto pr-6 pb-1 [mask-image:linear-gradient(to_right,#000_calc(100%_-_1.5rem),transparent)] [scrollbar-width:none]"
    >
      {FORMATIONS.map((f) => {
        const percent = familiarity.get(f)?.percent;
        return (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={value === f}
            aria-label={percent === undefined ? f : `${f}, benimseme %${percent}`}
            onClick={() => onChange(f)}
            className={cn(
              "flex min-h-11 shrink-0 snap-start flex-col items-center justify-center rounded-md border px-3 font-display text-sm leading-tight font-bold tabular-nums",
              value === f ? "border-home bg-home/15 text-home" : "border-border hover:bg-surface-2",
            )}
          >
            {f}
            {percent !== undefined && (
              <span className="font-sans text-[11px] font-normal text-muted">%{percent}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** İlk 11 özeti: güç ortalaması (renkli), kondisyon ortalaması ve mevki dışı sayısı. */
function LineupStats({ summary }: { summary: ReturnType<typeof lineupSummary> }) {
  return (
    <dl className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {summary.average !== null && (
        <div className="flex items-center gap-1">
          <dt>İlk 11 ort.</dt>
          <dd>
            <AbilityBadge value={summary.average} size="sm" />
          </dd>
        </div>
      )}
      {summary.condition !== null && (
        <div className="flex items-center gap-1">
          <dt>Kondisyon</dt>
          <dd className="font-semibold text-foreground tabular-nums">%{summary.condition}</dd>
        </div>
      )}
      {summary.outOfPosition > 0 && (
        <div className="flex items-center gap-1 text-warning">
          <dt>Mevki dışı</dt>
          <dd className="font-semibold tabular-nums">{summary.outOfPosition}</dd>
        </div>
      )}
    </dl>
  );
}
