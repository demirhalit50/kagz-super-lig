import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  CUP_ROUND_LABELS,
  FORFEIT_SCORE,
  type Club,
  type Competition,
  type Fixture,
  type FixtureCancelMode,
} from "@kagz/shared";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useCancelFixture,
  useClubs,
  useCup,
  useFixtures,
  useLeagueStructure,
  usePostponeFixture,
  useReplayFixture,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";
import { fromLocalInput, toLocalInput } from "./admin-time";

const STATUS_LABEL: Record<Fixture["status"], string> = {
  scheduled: "Planlandı",
  locked: "Taktik kilitli",
  live: "Canlı",
  played: "Oynandı",
  postponed: "Ertelendi",
  cancelled: "İptal edildi",
};

type Action = { kind: "reschedule" | "replay" | "cancel"; fixture: Fixture };

const notPlayed = (f: Fixture) =>
  f.status === "scheduled" || f.status === "locked" || f.status === "postponed";

const competitionOf = (f: Fixture): Competition => f.competition ?? "league";

const COMPETITION_LABEL: Record<Competition, string> = {
  league: "Lig",
  cup: "Kupa",
  playoff: "Play-off",
  friendly: "Dostluk",
  tournament: "Salı Turnuvası",
};

const EMPTY_TEXT: Record<Competition, string> = {
  league: "Bu sezon lig maçı yok.",
  cup: "Bu sezon kupa maçı yok.",
  playoff: "Play-off maçı lig maçları bitince kurulur.",
  friendly: "Dostluk maçı yok.",
  tournament: "Salı Turnuvası maçı yok.",
};

/**
 * Maç yönetimi: yarışmaya (lig, kupa, play-off) ve haftaya / tura göre fikstür; oynanmamış maçın
 * saatini değiştir (ertele ya da öne al) ya da iptal et, oynanmış lig maçını yeniden oynat.
 */
export function FixturesAdmin() {
  const structure = useLeagueStructure();
  const competitions: Competition[] =
    structure.data?.divisions.length === 2 ? ["league", "cup", "playoff"] : ["league", "cup"];
  const [competition, setCompetition] = useState<Competition>("league");
  // Lig: kullanıcı ekranlarıyla aynı sorgu (önbellek ortak).
  const fixtures = useFixtures(competition === "league" ? {} : { competition });
  const cup = useCup(competition === "cup");
  const clubs = useClubs();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const all = useMemo(() => fixtures.data ?? [], [fixtures.data]);
  const rounds = useMemo(() => [...new Set(all.map((f) => f.round))].sort((a, b) => a - b), [all]);
  const [round, setRound] = useState<number | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  useEffect(() => {
    if (round === null && all.length) setRound(all.find(notPlayed)?.round ?? all[0]!.round);
  }, [all, round]);

  const roundLabel = (r: number) => {
    if (competition === "league") return `${r}. hafta`;
    if (competition === "playoff") return "Play-off";
    const key = cup.data?.rounds[r - 1]?.round;
    return key ? CUP_ROUND_LABELS[key] : `${r}. tur`;
  };
  const pickCompetition = (c: Competition) => {
    setCompetition(c);
    setRound(null);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Maçlar</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Choice
          label="Yarışma"
          options={competitions.map((c) => ({ value: c, label: COMPETITION_LABEL[c] }))}
          value={competition}
          onChange={pickCompetition}
        />
        {(competition === "league" || rounds.length > 1) && (
          <label className="flex items-center gap-2 text-sm">
            {competition === "league" ? "Hafta" : "Tur"}
            <select
              className={cn(fieldClass, "w-auto")}
              value={round ?? ""}
              onChange={(e) => setRound(Number(e.target.value))}
            >
              {rounds.map((r) => (
                <option key={r} value={r}>
                  {roundLabel(r)}
                </option>
              ))}
            </select>
          </label>
        )}
        {competition !== "league" && rounds.length === 1 && round !== null && (
          <p className="text-sm font-medium">{roundLabel(round)}</p>
        )}
        {fixtures.isSuccess && all.length === 0 && (
          <p className="text-sm text-muted">{EMPTY_TEXT[competition]}</p>
        )}
        <ul className="flex flex-col gap-2">
          {all
            .filter((f) => f.round === round)
            .map((f) => (
              <FixtureAdminRow key={f.id} fixture={f} clubs={byId} onAction={setAction} />
            ))}
        </ul>
        <p className="text-xs text-muted">
          Maçı hemen oynatmak için saatini birkaç dakika sonraya al: saati gelince maç kendiliğinden
          oynanır (ya da Lig kartındaki "Maç gününü çalıştır" ile).
          {competition !== "league" &&
            " Kupa ve play-off maçı yeniden oynatılamaz; oynanmamışsa yalnızca hükmen iptal edilir."}
        </p>
      </CardContent>
      {action?.kind === "cancel" ? (
        <CancelFixtureSheet fixture={action.fixture} clubs={byId} onClose={() => setAction(null)} />
      ) : (
        action && (
          <FixtureActionSheet action={action} clubs={byId} onClose={() => setAction(null)} />
        )
      )}
    </Card>
  );
}

const name = (clubs: Map<string, Club>, id: string) => clubs.get(id)?.name ?? id;

function FixtureAdminRow({
  fixture: f,
  clubs,
  onAction,
}: {
  fixture: Fixture;
  clubs: Map<string, Club>;
  onAction: (a: Action) => void;
}) {
  const open = notPlayed(f);
  return (
    <li className="rounded-lg border border-border p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {name(clubs, f.homeClubId)} – {name(clubs, f.awayClubId)}
          </span>
          <span className="text-xs text-muted">
            {formatKickoff(f.scheduledAt)}
            {f.score && ` · ${f.score.home}–${f.score.away}`}
          </span>
        </span>
        <Badge variant="outline" className="shrink-0">
          {f.forfeit ? "Hükmen" : STATUS_LABEL[f.status]}
        </Badge>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {open && (
          <Button variant="outline" onClick={() => onAction({ kind: "reschedule", fixture: f })}>
            Saati değiştir
          </Button>
        )}
        {open && isFeatureReady("fixtureCancel") && (
          <Button variant="outline" onClick={() => onAction({ kind: "cancel", fixture: f })}>
            İptal et
          </Button>
        )}
        {f.status === "played" && !f.forfeit && competitionOf(f) === "league" && (
          <Button variant="outline" onClick={() => onAction({ kind: "replay", fixture: f })}>
            Yeniden oynat
          </Button>
        )}
      </div>
    </li>
  );
}

function ReasonField({
  value,
  onChange,
  required,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  required: boolean;
  placeholder: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Gerekçe {required ? "(zorunlu)" : "(isteğe bağlı)"}
      <textarea
        className={cn(fieldClass, "min-h-20")}
        value={value}
        maxLength={ADMIN_REASON_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <span className="text-xs text-muted">
        En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
      </span>
    </label>
  );
}

function FixtureActionSheet({
  action,
  clubs,
  onClose,
}: {
  action: Action;
  clubs: Map<string, Club>;
  onClose: () => void;
}) {
  const f = action.fixture;
  const replay = action.kind === "replay";
  const postpone = usePostponeFixture();
  const replayM = useReplayFixture();
  const mutation = replay ? replayM : postpone;
  const [when, setWhen] = useState(toLocalInput(f.scheduledAt));
  const [reason, setReason] = useState("");
  const scheduledAt = fromLocalInput(when);
  const reasonOk = reason.trim().length >= ADMIN_REASON_MIN;
  const canSubmit = scheduledAt !== null && (reasonOk || (!replay && reason.trim() === ""));
  const earlier =
    !replay && scheduledAt !== null && Date.parse(scheduledAt) < Date.parse(f.scheduledAt);

  const submit = () => {
    if (!scheduledAt) return;
    const r = reason.trim();
    if (replay) replayM.mutate({ fixtureId: f.id, scheduledAt, reason: r }, { onSuccess: onClose });
    else
      postpone.mutate(
        { fixtureId: f.id, scheduledAt, ...(r ? { reason: r } : {}) },
        { onSuccess: onClose },
      );
  };

  return (
    <ActionSheet
      title={replay ? "Maçı yeniden oynat" : "Maçın saatini değiştir"}
      submitLabel={replay ? "Yeniden oynat" : earlier ? "Öne al" : "Kaydet"}
      submitting={mutation.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(mutation.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm font-semibold">
        {name(clubs, f.homeClubId)} – {name(clubs, f.awayClubId)}
        {f.score && ` (${f.score.home}–${f.score.away})`}
      </p>
      {replay && (
        <p className="rounded-md bg-danger/10 p-2 text-sm">
          Bu maçın sonucu silinir ve maç <strong>yeni bir seed</strong> ile baştan oynanır. Yeni
          seed'in hash'i hemen yayımlanır.
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {replay ? "Yeniden oynanacağı saat" : "Yeni saat"} (İstanbul)
        <input
          type="datetime-local"
          className={fieldClass}
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </label>
      {!replay && (
        <p className="text-xs text-muted">
          Şu an: {formatKickoff(f.scheduledAt)}. Daha geç bir saat ertelemek, daha erken bir saat
          öne almaktır.
        </p>
      )}
      {earlier && (
        <p role="note" className="rounded-md bg-warning/10 p-2 text-sm">
          Maç <strong>öne alınıyor</strong>. Taktik kilidi de öne kayar; menajerler taktiğini daha
          erken kaydetmeli. Duyurmayı unutma.
        </p>
      )}
      <ReasonField
        value={reason}
        onChange={setReason}
        required={replay}
        placeholder={replay ? "Ör. motor hatası nedeniyle" : "Ör. sunucu bakımı"}
      />
    </ActionSheet>
  );
}

const MODE_LABEL: Record<FixtureCancelMode, string> = {
  void: "Oynanmamış say",
  forfeit: "Hükmen",
};

function CancelFixtureSheet({
  fixture: f,
  clubs,
  onClose,
}: {
  fixture: Fixture;
  clubs: Map<string, Club>;
  onClose: () => void;
}) {
  const cancel = useCancelFixture();
  // Kupa ve play-off maçı oynanmamış sayılamaz (turu biri geçmeli): yalnızca hükmen.
  const competition = competitionOf(f);
  const knockout = competition !== "league";
  const [mode, setMode] = useState<FixtureCancelMode>(knockout ? "forfeit" : "void");
  const [winner, setWinner] = useState<"home" | "away" | null>(null);
  const [reason, setReason] = useState("");
  const home = name(clubs, f.homeClubId);
  const away = name(clubs, f.awayClubId);
  const canSubmit =
    reason.trim().length >= ADMIN_REASON_MIN && (mode === "void" || winner !== null);

  const submit = () =>
    cancel.mutate(
      {
        fixtureId: f.id,
        mode,
        reason: reason.trim(),
        ...(mode === "forfeit" && winner ? { winner } : {}),
      },
      { onSuccess: onClose },
    );

  return (
    <ActionSheet
      title="Maçı iptal et"
      submitLabel="İptal et"
      submitting={cancel.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(cancel.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm font-semibold">
        {home} – {away}
      </p>
      {knockout ? (
        <p className="text-xs text-muted">
          {COMPETITION_LABEL[competition]} maçı yalnızca hükmen iptal edilir.
        </p>
      ) : (
        <Choice
          label="Nasıl iptal edilsin?"
          options={(["void", "forfeit"] as const).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          value={mode}
          onChange={setMode}
        />
      )}
      {mode === "void" ? (
        <p className="text-xs text-muted">
          Maç hiç oynanmamış sayılır, kimse puan almaz. Fikstürde "İptal" yazar.
        </p>
      ) : (
        <>
          <Choice
            label="Hükmen kazanan"
            options={[
              { value: "home" as const, label: home },
              { value: "away" as const, label: away },
            ]}
            value={winner}
            onChange={setWinner}
          />
          <p className="text-xs text-muted">
            Seçilen takım {FORFEIT_SCORE}-0 kazanmış sayılır ve{" "}
            {competition === "league"
              ? "3 puan alır"
              : competition === "cup"
                ? "turu geçer"
                : "play-off'u kazanır"}
            . Maç oynanmaz; oyuncu istatistiği ve maç geliri yazılmaz.
          </p>
        </>
      )}
      <p className="text-xs text-muted">Bu maça oynanmış açık iddialar iade edilir.</p>
      <ReasonField
        value={reason}
        onChange={setReason}
        required
        placeholder="Ör. takım sahibi ayrıldı"
      />
    </ActionSheet>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5 text-sm">
      <legend className="mb-1.5 font-medium">{label}</legend>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "grid gap-1 rounded-lg bg-surface-2 p-1",
          options.length === 3 ? "grid-cols-3" : "grid-cols-2",
        )}
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "min-h-11 truncate rounded-md px-2 font-medium",
              value === o.value ? "bg-background shadow-sm" : "text-muted",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
