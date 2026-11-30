import { ApiRequestError, FORMATIONS, type PlayerPublic, type Tactic } from "@kagz/shared";
import { Save, Wand2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  autoFill,
  changeFormation,
  initialDraft,
  sameAsSaved,
  toTactic,
} from "@/features/tactic/lineup-editor";
import { LineupEditor } from "@/features/tactic/LineupEditor";
import { useClub, useMe, useSaveTactic, useTactic } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";

const INSTRUCTION_LABELS = {
  mentality: "Oyun anlayışı",
  pressing: "Pres yoğunluğu",
  defensiveLine: "Savunma hattı",
  tempo: "Tempo",
  width: "Genişlik",
  passingStyle: "Pas stili",
} as const;

export function saveErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.status === 400) return "Kadroda olmayan bir oyuncu var. Sayfayı yenileyip tekrar dene.";
    if (err.status === 403) return "Yalnızca kendi kulübünün taktiğini kaydedebilirsin.";
    if (err.status === 409 || err.status === 423) return "Maç yaklaştığı için taktik kilitli.";
  }
  return "Kaydedilemedi. Biraz sonra tekrar dene.";
}

/** Taktik ekranı: formasyon, ilk 11 ve yedekler. Roller ve talimatların düzenlenmesi sonraki adımda. */
export function TacticPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const club = useClub(clubId);
  const tactic = useTactic(clubId);

  if (!clubId) {
    return (
      <>
        <PageTitle>Taktik</PageTitle>
        <Placeholder phase="Kulübün yok">
          Henüz sana bir kulüp atanmadı. Lig yöneticisine yaz.
        </Placeholder>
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
  const save = useSaveTactic(clubId);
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

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <LineupEditor draft={draft} players={players} onChange={setDraft} />

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Takım talimatları</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="text-sm">
              {Object.entries(INSTRUCTION_LABELS).map(([key, label]) => (
                <div key={key} className="flex justify-between border-b border-border/50 py-1.5">
                  <dt className="text-muted">{label}</dt>
                  <dd className="tabular-nums">
                    {draft.rest.instructions[key as keyof typeof INSTRUCTION_LABELS]} / 5
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-muted">
              Talimatlar ve rollerin düzenlenmesi bir sonraki güncellemede geliyor.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Kaydet çubuğu: telefonda alt menünün hemen üstünde sabit. */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-3 rounded-lg border border-border bg-surface/95 p-3 backdrop-blur md:bottom-4">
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
