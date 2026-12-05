import { isAvailable, unavailableText } from "@/features/squad/Availability";
import { ApiRequestError, FORMATIONS, type PlayerPublic, type Tactic } from "@kagz/shared";
import { Save, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  advancedCount,
  autoFill,
  changeFormation,
  initialDraft,
  sameAsSaved,
  toTactic,
  type LineupDraft,
} from "@/features/tactic/lineup-editor";
import { InstructionsEditor } from "@/features/tactic/InstructionsEditor";
import { LineupEditor } from "@/features/tactic/LineupEditor";
import { RolesEditor } from "@/features/tactic/RolesEditor";
import { PressSummary } from "@/features/press/PressConferenceCard";
import { NextOpponentCard } from "@/features/tactic/NextOpponentCard";
import { AnalystOpponentSection } from "@/features/analyst/AnalystReports";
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

const TABS = [
  { key: "lineup", label: "Dizilim" },
  { key: "roles", label: "Roller" },
  { key: "instructions", label: "Talimatlar" },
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
        <LoadingList rows={3} />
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
      players={club.data.players}
      saved={tactic.data?.tactic?.tactic ?? null}
    />
  );
}

function TacticEditor({
  clubId,
  players,
  saved,
}: {
  clubId: string;
  players: PlayerPublic[];
  saved: Tactic | null;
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
  const current = save.data?.tactic ?? saved;
  const dirty = !sameAsSaved(draft, current);

  const onSave = () => {
    const result = toTactic(draft);
    if ("error" in result) return setFormError(result.error);
    setFormError(null);
    save.mutate(result.tactic);
  };

  const message = formError ?? (save.error ? saveErrorMessage(save.error) : null);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Taktik</PageTitle>

      {!fromSaved && !save.isSuccess && (
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted">
          Henüz kayıtlı taktiğin yok; maçta otomatik dizilim oynar. Aşağıdaki öneriyi düzenleyip
          kaydedebilirsin.
        </p>
      )}

      {next.isSuccess && <NextOpponentCard clubId={clubId} next={next.data} clubs={clubs.data} />}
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

      <div
        role="tablist"
        aria-label="Taktik bölümleri"
        className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1"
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
              "min-h-11 rounded-md text-sm font-medium",
              tab === t.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "lineup" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <div role="radiogroup" aria-label="Formasyon" className="flex flex-wrap gap-1.5">
                {FORMATIONS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={draft.formation === f}
                    onClick={() => setDraft(changeFormation(draft, f, players))}
                    className={cn(
                      "min-h-11 rounded-md border px-3 font-display text-sm font-bold tabular-nums",
                      draft.formation === f
                        ? "border-home bg-home/15 text-home"
                        : "border-border hover:bg-surface-2",
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDraft(autoFill(players, draft.formation, draft.rest))}
              >
                <Wand2 /> Otomatik doldur
              </Button>
            </div>
            <UnavailableWarning draft={draft} players={players} />
            <LineupEditor draft={draft} players={players} status={status} onChange={setDraft} />
          </div>
        )}
        {tab === "roles" && <RolesEditor draft={draft} players={players} onChange={setDraft} />}
        {tab === "instructions" && (
          <InstructionsEditor
            draft={draft}
            players={players}
            opponent={next.data}
            advanced={advanced}
            onAdvancedChange={setAdvanced}
            onChange={setDraft}
          />
        )}
      </div>

      {/* Kaydet çubuğu: telefonda alt menünün hemen üstünde sabit. */}
      <div className="vv-pin sticky bottom-[calc(4rem+var(--voice-bar,0px)+env(safe-area-inset-bottom))] z-10 flex items-center gap-3 rounded-lg border border-border bg-surface/95 p-3 backdrop-blur md:bottom-[calc(1rem+var(--voice-bar-md,0px))]">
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
