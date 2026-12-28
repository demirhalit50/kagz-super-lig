import {
  FORMATION_LAYOUTS,
  FORMATIONS,
  HALF_TIME_MINUTE,
  liveOrderClockMinute,
  type Formation,
  type LiveSubstitution,
  type LiveTacticChange,
  type LiveTacticStatus,
  type PlayerInstruction,
  type PlayerPublic,
} from "@kagz/shared";
import { SlidersHorizontal, Undo2, X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";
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

/**
 * Emrin devreye girdiği an ekranda: motor dakikası m, saat m+1. dakikayı gösterir. 90'dan sonrası
 * ikinci yarının eklenen süresidir ("90+2. dakikada"; GAME_DESIGN › Uzatma dakikaları).
 */
export function effectLabel(minute: number, secondHalfAdded?: number | null): string {
  if (minute === HALF_TIME_MINUTE) return "devre arasında";
  const at = liveOrderClockMinute(minute, secondHalfAdded);
  return at.added ? `${at.minute}+${at.added}. dakikada` : `${at.minute}. dakikada`;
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
  const drag = useSheetDrag(() => setOpen(false));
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
            ref={drag.panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Canlı taktik"
            className="sheet-panel relative flex max-h-[90%] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-xl border border-border bg-background p-4 md:rounded-xl"
          >
            <SheetPill />
            <div {...drag.handleProps} className="flex items-center justify-between">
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

/** Canlı taktik taslağı: sol paneldeki oyuncu değişikliği ve "Taktik" penceresi aynı taslağı paylaşır. */
export interface LiveTacticDraft {
  fixtureId: string;
  players: PlayerPublic[];
  status: LiveTacticStatus;
  draft: LineupDraft;
  setDraft: (d: LineupDraft) => void;
  /** Sıraya alınmış (henüz gönderilmemiş) oyuncu değişiklikleri. */
  subs: LiveSubstitution[];
  /** Kalan oyuncu değişikliği hakkı (sıradakiler düşülmüş). */
  subsLeft: number;
  addSub: (outPlayerId: string, inPlayerId: string) => void;
  removeSub: (inPlayerId: string) => void;
  change: LiveTacticChange | null;
  reset: () => void;
  send: ReturnType<typeof useSendLiveTactic>;
}

interface LiveTacticCtx {
  query: ReturnType<typeof useLiveTactic>;
  form: LiveTacticDraft | null;
}

const LiveTacticContext = createContext<LiveTacticCtx | null>(null);

/** Sağlayıcının içindeki taslak; sağlayıcı yoksa ya da durum yüklenmediyse null. */
export function useLiveTacticDraft(): LiveTacticDraft | null {
  return useContext(LiveTacticContext)?.form ?? null;
}

// Sunucudaki hal değişince (değişiklik devreye girdi, otomatik değişiklik, kırmızı kart)
// taslak yeniden kurulur.
const statusKey = (s: LiveTacticStatus) =>
  [s.applied.length, s.pending?.minute, s.substitutions.used, s.sentOff.length].join();

/**
 * Menajer değişiklik hazırlarken kırmızı kart ya da zorunlu değişiklik olursa hazırladıkları
 * silinmez: hâlâ yapılabilen oyuncu değişiklikleri, diziliş ve talimatlar yeni hâle taşınır. Kendi
 * gönderdiği değişiklik sıraya ya da devreye girince taslak sıfırlanır.
 */
function carryDraft(
  old: LocalDraft,
  status: LiveTacticStatus,
  players: PlayerPublic[],
): LocalDraft {
  const applied = status.applied.length;
  const fresh: LocalDraft = {
    key: statusKey(status),
    applied,
    base: status,
    draft: draftFromStatus(status),
    subs: [],
  };
  if (!old.draft || !old.base || status.pending || old.base.pending || old.applied !== applied)
    return fresh;
  if (!buildChange(old.base, old.draft, old.subs)) return fresh;
  let next: LocalDraft = {
    ...fresh,
    draft: {
      ...fresh.draft!,
      rest: {
        ...fresh.draft!.rest,
        instructions: old.draft.rest.instructions,
        playerInstructions: (old.draft.rest.playerInstructions ?? []).filter((p) =>
          status.lineup.some((s) => s.playerId === p.playerId),
        ),
      },
    },
  };
  let left = status.substitutions.max - status.substitutions.used;
  for (const s of old.subs) {
    const possible =
      status.lineup.some((l) => l.playerId === s.outPlayerId) &&
      status.bench.includes(s.inPlayerId);
    if (!possible || left <= 0) continue;
    next = withSub(next, s.outPlayerId, s.inPlayerId);
    left--;
  }
  return { ...next, draft: changeFormation(next.draft!, old.draft.formation, players) };
}

interface LocalDraft {
  key: string;
  /** Taslağın kurulduğu durum ve o andaki devreye girmiş değişiklik sayısı. */
  applied?: number;
  base?: LiveTacticStatus;
  draft: LineupDraft | null;
  subs: LiveSubstitution[];
}

function withSub(l: LocalDraft, out: string, incoming: string): LocalDraft {
  if (!l.draft) return l;
  return {
    ...l,
    subs: [...l.subs, { outPlayerId: out, inPlayerId: incoming }],
    draft: {
      ...l.draft,
      slots: l.draft.slots.map((id) => (id === out ? incoming : id)),
      bench: l.draft.bench.filter((id) => id !== incoming),
      rest: {
        ...l.draft.rest,
        playerInstructions: (l.draft.rest.playerInstructions ?? []).filter(
          (p) => p.playerId !== out,
        ),
      },
    },
  };
}

function withoutSub(l: LocalDraft, incoming: string, benchOrder: string[]): LocalDraft {
  const sub = l.subs.find((s) => s.inPlayerId === incoming);
  if (!sub || !l.draft) return l;
  const bench = new Set([...l.draft.bench, incoming]);
  return {
    ...l,
    subs: l.subs.filter((s) => s !== sub),
    draft: {
      ...l.draft,
      slots: l.draft.slots.map((id) => (id === incoming ? sub.outPlayerId : id)),
      bench: benchOrder.filter((id) => bench.has(id)),
      rest: {
        ...l.draft.rest,
        playerInstructions: (l.draft.rest.playerInstructions ?? []).filter(
          (p) => p.playerId !== incoming,
        ),
      },
    },
  };
}

/** Canlı taktik durumunu çeker ve taslağı içindeki bileşenlerle paylaşır. */
export function LiveTacticProvider({
  fixtureId,
  players,
  children,
}: {
  fixtureId: string;
  players: PlayerPublic[];
  children: ReactNode;
}) {
  const query = useLiveTactic(fixtureId, true);
  const send = useSendLiveTactic(fixtureId);
  const status = query.data;
  const [local, setLocal] = useState<LocalDraft>({ key: "", draft: null, subs: [] });
  let cur = local;
  if (status && local.key !== statusKey(status)) {
    cur = carryDraft(local, status, players);
    setLocal(cur);
  }

  let form: LiveTacticDraft | null = null;
  if (status && cur.draft) {
    const { draft, subs } = cur;
    form = {
      fixtureId,
      players,
      status,
      draft,
      setDraft: (d) => setLocal((l) => ({ ...l, draft: d })),
      subs,
      subsLeft: status.substitutions.max - status.substitutions.used - subs.length,
      addSub: (out, incoming) => setLocal((l) => withSub(l, out, incoming)),
      removeSub: (incoming) => setLocal((l) => withoutSub(l, incoming, status.bench)),
      change: buildChange(status, draft, subs),
      reset: () => {
        setLocal((l) => ({ ...l, draft: draftFromStatus(status), subs: [] }));
        send.reset();
      },
      send,
    };
  }

  return (
    <LiveTacticContext.Provider value={{ query, form }}>{children}</LiveTacticContext.Provider>
  );
}

/** Pencere ve hak durumu, bekleyen değişiklik ya da kapalı olma nedeni. */
export function LiveTacticStatusLine({
  status,
  compact,
}: {
  status: LiveTacticStatus;
  compact?: boolean;
}) {
  const { total } = status.windows;
  const windowsLeft = total === null ? null : Math.max(0, total - status.windows.used);
  // Kalan hak gösterilir: "0/5" gibi kullanılanı yazmak "hakkın yok" diye okunuyordu.
  const subsLeft = Math.max(0, status.substitutions.max - status.substitutions.used);
  return (
    <div role="status" className="flex flex-col gap-1 rounded-md bg-surface-2 px-3 py-2 text-sm">
      {compact ? (
        <span>
          {windowsLeft === null ? (
            "Taktik değişikliği sınırsız"
          ) : (
            <>
              Kalan pencere <strong>{windowsLeft}</strong>/{total}
            </>
          )}{" "}
          · Kalan oyuncu değişikliği <strong>{subsLeft}</strong>/{status.substitutions.max}
        </span>
      ) : (
        <>
          {windowsLeft === null ? (
            <span>Taktik değişikliği sınırsız: biri devreye girince yenisini yapabilirsin.</span>
          ) : (
            <span>
              Kalan değişiklik penceresi: <strong>{windowsLeft}</strong> / {total}
              {!status.halfTimeUsed && " (devre arası ayrıca sayılmaz)"}
            </span>
          )}
          <span>
            Kalan oyuncu değişikliği: <strong>{subsLeft}</strong> / {status.substitutions.max}
          </span>
        </>
      )}
      {status.pending ? (
        <span className="text-warning">
          Değişikliğin {effectLabel(status.pending.minute, status.secondHalfAdded)} devreye girecek.
        </span>
      ) : status.open ? (
        <span className="text-muted">
          Şimdi gönderirsen {effectLabel(status.nextMinute, status.secondHalfAdded)} devreye girer.
          {!compact && " Rakibe bildirim gitmez."}
        </span>
      ) : null}
      {!status.open && status.closedReason && status.closedReason !== "pending" && (
        <span className="text-warning">{CLOSED_TEXT[status.closedReason]}</span>
      )}
    </div>
  );
}

/** Gönder / Vazgeç satırı (sol panel ve "Taktik" penceresi ortak). */
export function LiveTacticSendBar({ form }: { form: LiveTacticDraft }) {
  const { send, change, status, subs } = form;
  return (
    <>
      {send.error && <ErrorBox error={send.error} />}
      <div className="sticky bottom-0 flex gap-2 bg-background pt-2">
        <Button
          variant="outline"
          onClick={form.reset}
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
    </>
  );
}

/** "Taktik" penceresinin içi. Sağlayıcı içinde değilse kendi sağlayıcısını kurar (ör. testler). */
export function LiveTacticPanel({
  fixtureId,
  players,
}: {
  fixtureId: string;
  players: PlayerPublic[];
}) {
  const ctx = useContext(LiveTacticContext);
  if (!ctx) {
    return (
      <LiveTacticProvider fixtureId={fixtureId} players={players}>
        <LiveTacticPanel fixtureId={fixtureId} players={players} />
      </LiveTacticProvider>
    );
  }
  if (ctx.query.isLoading) return <LoadingList rows={3} />;
  if (ctx.query.error || !ctx.form) return <ErrorBox error={ctx.query.error} />;
  return <LiveTacticForm form={ctx.form} />;
}

function LiveTacticForm({ form }: { form: LiveTacticDraft }) {
  const { status, draft, setDraft, players, subs, send } = form;
  const name = playerName(players);

  return (
    <div className="flex flex-col gap-4">
      <LiveTacticStatusLine status={status} />

      <fieldset disabled={!status.open || send.isPending} className="flex flex-col gap-4">
        <section aria-labelledby="lt-subs" className="flex flex-col gap-2">
          <h3 id="lt-subs" className="font-semibold">
            Oyuncu değişikliği
          </h3>
          {subs.length > 0 && <QueuedSubs form={form} name={name} />}
          <p className="text-sm text-muted">
            Oyuncu ve diziliş değişikliği <strong>Değişiklik</strong> düğmesinde. Buradakilerle
            birlikte tek seferde gönderilir.
          </p>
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
          {(status.condition || status.rating) && (
            <p className="text-xs text-muted">
              {status.condition && <span>% = oyuncunun şu anki kondisyonu.</span>}{" "}
              {status.rating && (
                <span>
                  Ondalıklı sayı = o ana kadarki maç puanı; 10 dakikadan az oynayanın puanı yok.
                </span>
              )}
            </p>
          )}
          <RolesEditor
            draft={draft}
            players={players}
            onChange={setDraft}
            condition={(id) => status.condition?.[id]}
            rating={status.rating ? (id) => status.rating?.[id] : undefined}
          />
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
                formation={draft.formation}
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

      <LiveTacticSendBar form={form} />
    </div>
  );
}

/** Oyuncunun ekrandaki adı: forma numarası, ad soyad, mevki. */
export function playerName(players: PlayerPublic[]) {
  const byId = new Map(players.map((p) => [p.id, p]));
  return (id: string) => {
    const p = byId.get(id);
    return p ? `${p.shirtNumber ?? "–"} ${p.firstName} ${p.lastName} (${p.position})` : id;
  };
}

/** Sıraya alınmış oyuncu değişiklikleri; her biri geri alınabilir. */
export function QueuedSubs({
  form,
  name,
}: {
  form: LiveTacticDraft;
  name: (id: string) => string;
}) {
  return (
    <ul aria-label="Sıradaki değişiklikler" className="flex flex-col gap-1 text-sm">
      {form.subs.map((s) => (
        <li key={s.inPlayerId} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="text-danger">↓ {name(s.outPlayerId)}</span>{" "}
            <span className="text-success">↑ {name(s.inPlayerId)}</span>
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Geri al: ${name(s.inPlayerId)}`}
            disabled={form.send.isPending}
            onClick={() => form.removeSub(s.inPlayerId)}
          >
            <Undo2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}
