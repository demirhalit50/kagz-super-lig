import {
  FORMATION_LAYOUTS,
  FORMATIONS,
  HALF_TIME_MINUTE,
  type Formation,
  type LiveSubstitution,
  type LiveTacticChange,
  type LiveTacticStatus,
  type PlayerInstruction,
  type PlayerPublic,
} from "@kagz/shared";
import { SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { InstructionSet } from "@/features/tactic/InstructionsEditor";
import {
  changeFormation,
  effectiveOptions,
  effectivePlayStyle,
  effectiveSetPieces,
  setInstruction,
  setOption,
  setPlayStyle,
  setSetPiece,
  type LineupDraft,
} from "@/features/tactic/lineup-editor";
import { PlayerInstructionsEditor, PlayStyleOptionsSet } from "@/features/tactic/Pack3Editors";
import { RolesEditor } from "@/features/tactic/RolesEditor";
import { SetPieceOptionsSet, TacticOptionsSet } from "@/features/tactic/TacticOptionsEditor";
import { useLiveTactic, useSendLiveTactic } from "@/hooks/queries";
import { ErrorBox, LoadingList } from "@/pages/common";
import { stageButtonClass, type StageButtonLayout } from "./stage-button";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-surface-2 px-2 text-sm";

/** Emrin devreye girdiği an ekranda: motor dakikası m, saat m+1. dakikayı gösterir. */
export function effectLabel(minute: number): string {
  return minute === HALF_TIME_MINUTE ? "devre arasında" : `${minute + 1}. dakikada`;
}

const CLOSED_TEXT: Record<NonNullable<LiveTacticStatus["closedReason"]>, string> = {
  notLive: "Maç şu an canlı değil.",
  pending: "Gönderdiğin değişiklik devreye girmeden yenisi yapılamaz.",
  noWindows: "Değişiklik hakkın bitti.",
  tooLate: "Maçın sonuna çok az kaldı; değişiklik devreye giremez.",
};

/** Durumdan düzenlenecek taslak: sahadakiler formasyon yuvalarında, atılanların yeri boş. */
export function draftFromStatus(status: LiveTacticStatus): LineupDraft {
  const layout = FORMATION_LAYOUTS[status.formation];
  const slots: (string | null)[] = layout.map(() => null);
  const roles = layout.map((s) => s.role);
  for (const s of status.lineup) {
    slots[s.slot] = s.playerId;
    roles[s.slot] = s.role;
  }
  return {
    formation: status.formation,
    slots,
    roles,
    bench: [...status.bench],
    rest: {
      instructions: status.instructions,
      playerInstructions: status.playerInstructions,
    },
  };
}

const lineupOf = (d: LineupDraft) =>
  d.slots.flatMap((playerId, slot) => (playerId ? [{ slot, playerId, role: d.roles[slot]! }] : []));

const sortedInstructions = (list: PlayerInstruction[] | undefined) =>
  JSON.stringify([...(list ?? [])].sort((a, b) => (a.playerId < b.playerId ? -1 : 1)));

/**
 * Gönderilecek değişiklik: yalnızca değişen kısımlar. Diziliş, oyuncu değişikliklerinin
 * kendiliğinden getireceği halden (giren çıkanın yerine) farklıysa gönderilir.
 */
export function buildChange(
  status: LiveTacticStatus,
  draft: LineupDraft,
  subs: LiveSubstitution[],
): LiveTacticChange | null {
  const change: LiveTacticChange = {};
  if (subs.length) change.substitutions = subs;
  let expected = draftFromStatus(status);
  for (const s of subs) {
    expected = {
      ...expected,
      slots: expected.slots.map((id) => (id === s.outPlayerId ? s.inPlayerId : id)),
    };
  }
  if (
    draft.formation !== status.formation ||
    JSON.stringify(lineupOf(draft)) !== JSON.stringify(lineupOf(expected))
  ) {
    change.shape = { formation: draft.formation, lineup: lineupOf(draft) };
  }
  if (JSON.stringify(draft.rest.instructions) !== JSON.stringify(status.instructions)) {
    change.instructions = draft.rest.instructions;
  }
  const onPitch = new Set(draft.slots.filter(Boolean));
  const personal = (draft.rest.playerInstructions ?? []).filter((p) => onPitch.has(p.playerId));
  const before = status.playerInstructions.filter((p) => onPitch.has(p.playerId));
  if (sortedInstructions(personal) !== sortedInstructions(before)) {
    change.playerInstructions = personal;
  }
  return Object.keys(change).length ? change : null;
}

/** Maç ekranındaki "Taktik" düğmesi ve penceresi (yalnızca maçın menajerine görünür). */
export function LiveTacticButton({
  fixtureId,
  players,
  layout = "stage",
}: {
  fixtureId: string;
  players: PlayerPublic[];
  layout?: StageButtonLayout;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Canlı taktik"
        onClick={() => setOpen(true)}
        className={stageButtonClass(layout)}
      >
        <SlidersHorizontal className="size-4" aria-hidden />
        Taktik
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
          <div
            className="sheet-backdrop absolute inset-0 bg-black/60"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Canlı taktik"
            className="sheet-panel relative flex max-h-[90%] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-xl border border-border bg-background p-4 md:rounded-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Taktik değiştir</h2>
              <Button variant="ghost" size="icon" aria-label="Kapat" onClick={() => setOpen(false)}>
                <X />
              </Button>
            </div>
            <LiveTacticPanel fixtureId={fixtureId} players={players} />
          </div>
        </div>
      )}
    </>
  );
}

export function LiveTacticPanel({
  fixtureId,
  players,
}: {
  fixtureId: string;
  players: PlayerPublic[];
}) {
  const status = useLiveTactic(fixtureId, true);
  if (status.isLoading) return <LoadingList rows={3} />;
  if (status.error || !status.data) return <ErrorBox error={status.error} />;
  const s = status.data;
  // Sunucudaki hal değişince (değişiklik devreye girdi, otomatik değişiklik, kırmızı kart)
  // taslak yeniden kurulur.
  const key = [s.applied.length, s.pending?.minute, s.substitutions.used, s.sentOff.length].join();
  return <LiveTacticForm key={key} fixtureId={fixtureId} status={s} players={players} />;
}

function LiveTacticForm({
  fixtureId,
  status,
  players,
}: {
  fixtureId: string;
  status: LiveTacticStatus;
  players: PlayerPublic[];
}) {
  const [draft, setDraft] = useState(() => draftFromStatus(status));
  const [subs, setSubs] = useState<LiveSubstitution[]>([]);
  const [out, setOut] = useState("");
  const [incoming, setIncoming] = useState("");
  const send = useSendLiveTactic(fixtureId);
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string) => {
    const p = byId.get(id);
    return p ? `${p.shirtNumber ?? "–"} ${p.firstName} ${p.lastName} (${p.position})` : id;
  };
  const subsLeft = status.substitutions.max - status.substitutions.used - subs.length;
  const change = buildChange(status, draft, subs);
  const windowsLeft = Math.max(0, status.windows.total - status.windows.used);

  const addSub = () => {
    if (!out || !incoming) return;
    setSubs([...subs, { outPlayerId: out, inPlayerId: incoming }]);
    setDraft({
      ...draft,
      slots: draft.slots.map((id) => (id === out ? incoming : id)),
      bench: draft.bench.filter((id) => id !== incoming),
      rest: {
        ...draft.rest,
        playerInstructions: (draft.rest.playerInstructions ?? []).filter((p) => p.playerId !== out),
      },
    });
    setOut("");
    setIncoming("");
  };

  const reset = () => {
    setDraft(draftFromStatus(status));
    setSubs([]);
    send.reset();
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="flex flex-col gap-1 rounded-md bg-surface-2 px-3 py-2 text-sm">
        <span>
          Kalan değişiklik penceresi: <strong>{windowsLeft}</strong> / {status.windows.total}
          {!status.halfTimeUsed && " (devre arası ayrıca sayılmaz)"}
        </span>
        <span>
          Oyuncu değişikliği: {status.substitutions.used} / {status.substitutions.max}
        </span>
        {status.pending ? (
          <span className="text-warning">
            Değişikliğin {effectLabel(status.pending.minute)} devreye girecek.
          </span>
        ) : status.open ? (
          <span className="text-muted">
            Şimdi gönderirsen {effectLabel(status.nextMinute)} devreye girer. Rakibe bildirim
            gitmez.
          </span>
        ) : null}
        {!status.open && status.closedReason && status.closedReason !== "pending" && (
          <span className="text-warning">{CLOSED_TEXT[status.closedReason]}</span>
        )}
      </div>

      <fieldset disabled={!status.open || send.isPending} className="flex flex-col gap-4">
        <section aria-labelledby="lt-subs" className="flex flex-col gap-2">
          <h3 id="lt-subs" className="font-semibold">
            Oyuncu değişikliği
          </h3>
          {subs.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm">
              {subs.map((s) => (
                <li key={s.inPlayerId}>
                  <span className="text-danger">↓ {name(s.outPlayerId)}</span>{" "}
                  <span className="text-success">↑ {name(s.inPlayerId)}</span>
                </li>
              ))}
            </ul>
          )}
          {subsLeft > 0 && draft.bench.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Çıkan
                <select
                  className={selectClass}
                  value={out}
                  onChange={(e) => setOut(e.target.value)}
                >
                  <option value="">Seç</option>
                  {draft.slots
                    .filter((id): id is string => !!id)
                    .map((id) => (
                      <option key={id} value={id}>
                        {name(id)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Giren
                <select
                  className={selectClass}
                  value={incoming}
                  onChange={(e) => setIncoming(e.target.value)}
                >
                  <option value="">Seç</option>
                  {draft.bench.map((id) => (
                    <option key={id} value={id}>
                      {name(id)}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="outline"
                className="sm:col-span-2"
                disabled={!out || !incoming}
                onClick={addSub}
              >
                Değişikliği ekle
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted">Oyuncu değişikliği hakkı ya da yedek kalmadı.</p>
          )}
        </section>

        <section aria-labelledby="lt-formation" className="flex flex-col gap-2">
          <h3 id="lt-formation" className="font-semibold">
            Formasyon ve roller
          </h3>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Formasyon
            <select
              className={selectClass}
              value={draft.formation}
              onChange={(e) =>
                setDraft(changeFormation(draft, e.target.value as Formation, players))
              }
            >
              {FORMATIONS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          {draft.formation !== status.formation && (
            <p className="text-xs text-muted">
              Oyuncular yeni formasyonda mevkiye göre yerleşir. Takım bu formasyona alışık değilse
              verim kaybeder.
            </p>
          )}
          <RolesEditor draft={draft} players={players} onChange={setDraft} />
        </section>

        <section aria-labelledby="lt-ins" className="flex flex-col gap-2">
          <h3 id="lt-ins" className="font-semibold">
            Takım talimatları
          </h3>
          <InstructionSet
            prefix="live"
            values={draft.rest.instructions}
            onChange={(k, v) => setDraft(setInstruction(draft, k, v))}
          />
          <details className="rounded-md border border-border p-3">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
              Ayrıntılı talimatlar
            </summary>
            <div className="mt-3 flex flex-col gap-4">
              <TacticOptionsSet
                prefix="live"
                values={effectiveOptions(draft.rest.instructions)}
                onChange={(k, v) => setDraft(setOption(draft, k, v))}
              />
              <PlayStyleOptionsSet
                prefix="live"
                values={effectivePlayStyle(draft.rest.instructions)}
                onChange={(k, v) => setDraft(setPlayStyle(draft, k, v))}
              />
              <SetPieceOptionsSet
                prefix="live"
                values={effectiveSetPieces(draft.rest.instructions)}
                onChange={(k, v) => setDraft(setSetPiece(draft, k, v))}
              />
            </div>
          </details>
        </section>

        <details className="rounded-md border border-border p-3">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
            Oyuncu talimatları
          </summary>
          <div className="mt-3">
            <PlayerInstructionsEditor draft={draft} players={players} onChange={setDraft} />
          </div>
        </details>
      </fieldset>

      {send.error && <ErrorBox error={send.error} />}
      <div className="sticky bottom-0 flex gap-2 bg-background pt-2">
        <Button
          variant="outline"
          onClick={reset}
          disabled={send.isPending || (!change && !subs.length)}
        >
          Vazgeç
        </Button>
        <Button
          className="flex-1"
          disabled={!status.open || !change || send.isPending}
          onClick={() => change && send.mutate(change)}
        >
          {change ? "Değişikliği gönder" : "Değişiklik yok"}
        </Button>
      </div>
    </div>
  );
}
