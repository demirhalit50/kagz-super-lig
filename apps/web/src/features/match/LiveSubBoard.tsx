import {
  CONDITION_WARNING_BELOW,
  FORMATION_LAYOUTS,
  FORMATIONS,
  POSITION_LABELS,
  slotAbility,
  type PlayerPublic,
} from "@kagz/shared";
import { ArrowLeftRight, X } from "lucide-react";
import { useState, type DragEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PitchLines } from "@/features/tactic/LineupEditor";
import { changeFormation, spotOf, swap } from "@/features/tactic/lineup-editor";
import { cn } from "@/lib/utils";
import { LoadingList } from "@/pages/common";
import {
  LiveTacticSendBar,
  LiveTacticStatusLine,
  QueuedSubs,
  useLiveTacticDraft,
  type LiveTacticDraft,
} from "./LiveTactic";
import { ratingTone } from "./report";
import { stageButtonClass, type StageButtonLayout } from "./stage-button";
import { AbilityBadge } from "@/components/AbilityBadge";

const DRAG_TYPE = "application/x-kagz-live-sub";
type Pick = { kind: "pitch" | "bench"; id: string };

/**
 * Canlı maçta oyuncu değişikliği (Halit isteği, 2026-12-04): iki ayrı pencere, sahadakiler saha
 * görselinde dizilişiyle, yedekler liste olarak. Sahadaki bir oyuncuya ve bir yedeğe dokununca
 * değişiklik sıraya girer (onay adımı yok, geri alınabilir); çıkacak oyuncu seçilince yedekler o
 * yuvaya uygunluğa göre dizilir. Diziliş aynı ekrandaki düğmelerden değişir (Burak isteği,
 * 2026-12-28). Masaüstünde biri diğerinin üstüne sürüklenebilir. Sıradakiler
 * "Taktik" penceresindeki değişikliklerle birlikte tek seferde gönderilir.
 * Sahadaki iki oyuncuya art arda dokununca yer değiştirirler; seçili oyuncu boş yuvaya (kırmızı
 * kartla boşalan yer) da taşınabilir. Yer değiştirmek değişiklik hakkı harcamaz; kaleci kalede
 * kalır (sunucudaki `liveTacticProblem` kuralı).
 * `arrangement`: geniş ekranda sahnenin solunda alt alta, telefondaki panelde yan yana.
 */
export function LiveSubBoard({ arrangement }: { arrangement: "column" | "row" }) {
  const form = useLiveTacticDraft();
  const [out, setOut] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<string | null>(null);
  if (!form) return <LoadingList rows={3} />;

  const { status, draft, players, subs, subsLeft, send } = form;
  const byId = new Map(players.map((p) => [p.id, p]));
  // O anki kondisyon (sahadakiler yayındaki dakikadan, yedekler maça giriş); eski sunucuda yok.
  const condition = (id: string) => status.condition?.[id];
  // O ana kadarki maç puanı (en az 10 dakika oynayanlarda); eski sunucuda yok.
  const rating = (id: string) => status.rating?.[id];
  const name = shortName(players);
  const layout = FORMATION_LAYOUTS[draft.formation];
  const queuedIn = new Set(subs.map((s) => s.inPlayerId));
  const canMove = status.open && !send.isPending;
  const canSub = canMove && subsLeft > 0;
  // Seçim, taslak değişince (ör. "Taktik" penceresinden) geçersiz kalabilir.
  const outId = out && draft.slots.includes(out) ? out : null;
  const inId = incoming && draft.bench.includes(incoming) ? incoming : null;

  const clear = () => {
    setOut(null);
    setIncoming(null);
  };
  const confirm = (o: string, i: string) => {
    form.addSub(o, i);
    clear();
  };
  /** Sahadaki oyuncuyu başka bir yuvaya taşır (oradaki oyuncuyla yer değiştirir). */
  const moveTo = (playerId: string, slot: number) => {
    const from = draft.slots.indexOf(playerId);
    if (from <= 0 || slot <= 0 || from === slot) return false;
    form.setDraft(swap(draft, spotOf(draft, playerId), { kind: "slot", index: slot }));
    clear();
    return true;
  };
  const pick = (p: Pick) => {
    // İkinci dokunuş değişikliği tamamlar.
    if (canSub && p.kind === "pitch" && inId) return confirm(p.id, inId);
    if (canSub && p.kind === "bench" && outId) return confirm(outId, p.id);
    if (p.kind === "pitch") {
      if (outId && outId !== p.id && moveTo(outId, draft.slots.indexOf(p.id))) return;
      setOut(outId === p.id ? null : p.id);
    } else setIncoming(inId === p.id ? null : p.id);
  };
  const dnd = (p: Pick) =>
    canMove && (p.kind === "pitch" || canSub)
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(p));
            e.dataTransfer.effectAllowed = "move";
          },
          onDragOver: (e: DragEvent) => {
            if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
          },
          onDrop: (e: DragEvent) => {
            e.preventDefault();
            const from = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Pick;
            if (from.kind === "pitch" && p.kind === "pitch") {
              moveTo(from.id, draft.slots.indexOf(p.id));
              return;
            }
            if (from.kind === p.kind || !canSub) return;
            if (from.kind === "pitch") confirm(from.id, p.id);
            else confirm(p.id, from.id);
          },
        }
      : {};

  // Çıkacak oyuncu seçiliyken yedekler onun yuvasındaki güce göre dizilir: en uygun en üstte.
  const slotIndex = outId ? draft.slots.indexOf(outId) : -1;
  const slotPosition = layout[slotIndex]?.position;
  const fit = (id: string) => {
    const p = byId.get(id);
    return p && slotPosition ? slotAbility(p, slotPosition) : 0;
  };
  const benchOrder = slotPosition ? [...draft.bench].sort((a, b) => fit(b) - fit(a)) : draft.bench;

  const subsPossible = subsLeft > 0 && draft.bench.length > 0;
  const hint = !status.open
    ? null
    : outId
      ? subsPossible
        ? "Girecek yedeğe dokun. Yer değiştirmek için sahadaki başka oyuncuya dokun."
        : "Yer değiştireceği oyuncuya ya da boş yuvaya dokun."
      : inId
        ? "Çıkacak oyuncuya dokun."
        : subsLeft <= 0
          ? "Oyuncu değişikliği hakkın kalmadı. Yer değiştirmek için sahada iki oyuncuya dokun."
          : draft.bench.length === 0
            ? "Oyuna girebilecek yedek kalmadı. Yer değiştirmek için sahada iki oyuncuya dokun."
            : "Önce çıkacak oyuncuya, sonra girecek yedeğe dokun.";

  const row = arrangement === "row";
  const pitchWindow = (
    <section
      aria-label="Sahadakiler"
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-border bg-surface p-2",
        // Telefonda (yatay) pencere yüksekliğe sığar, genişliği orandan gelir.
        row && "aspect-[68/82] h-full max-h-[500px] shrink-0",
      )}
    >
      <h3 className="text-sm font-semibold">
        Sahadakiler <span className="font-normal text-muted">{draft.formation}</span>
        {status.condition && <span className="font-normal text-muted"> · % = kondisyon</span>}
      </h3>
      {/* Saha: alt taraf kendi kalemiz, hücum yukarı (taktik ekranıyla aynı). */}
      <div className="relative aspect-[68/70] w-full overflow-hidden rounded-md bg-[#14301f]">
        <PitchLines />
        {status.rating && (
          <p className="pointer-events-none absolute bottom-1 left-1.5 max-w-20 text-[11px] leading-3 text-white/75">
            Ondalıklı sayı = maç puanı
          </p>
        )}
        {layout.map((slot, i) => {
          const id = draft.slots[i];
          const p = id ? byId.get(id) : undefined;
          const style = {
            left: `${Math.min(90, Math.max(10, slot.y * 100))}%`,
            top: `${Math.min(92, Math.max(8, 100 - (slot.x / 0.66) * 100))}%`,
          };
          if (!id || !p) {
            // Boş yuva (kırmızı kart): seçili saha oyuncusu buraya taşınabilir; kale yuvası hariç.
            const target = canMove && outId !== null && i > 0;
            return (
              <button
                key={i}
                type="button"
                disabled={!target}
                onClick={() => outId && moveTo(outId, i)}
                onDragOver={(e) => {
                  if (canMove && i > 0 && e.dataTransfer.types.includes(DRAG_TYPE))
                    e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as Pick;
                  if (from.kind === "pitch") moveTo(from.id, i);
                }}
                aria-label={`${POSITION_LABELS[slot.position]} yuvası: boş${target ? ", seçili oyuncuyu buraya taşı" : ""}`}
                className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center outline-none disabled:cursor-default"
                style={style}
              >
                <span
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full border-2 border-dashed border-white/50 text-[11px] text-white/60",
                    target && "border-warning text-warning",
                  )}
                >
                  –
                </span>
              </button>
            );
          }
          const sel = outId === id;
          const fresh = queuedIn.has(id);
          const cond = condition(id);
          const rate = fresh ? undefined : rating(id);
          return (
            <button
              key={i}
              type="button"
              disabled={!canMove || fresh}
              onClick={() => pick({ kind: "pitch", id })}
              aria-pressed={sel}
              aria-label={`${POSITION_LABELS[slot.position]}: ${p.firstName} ${p.lastName}${fresh ? ", oyuna girecek" : ""}${cond === undefined ? "" : `, kondisyon %${cond}`}${rate === undefined ? "" : `, maç puanı ${rate.toFixed(1)}`}`}
              {...dnd({ kind: "pitch", id })}
              className="absolute flex w-14 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 outline-none disabled:cursor-default"
              style={style}
            >
              <span
                className={cn(
                  "relative flex size-11 items-center justify-center rounded-full border-2 border-white/80 bg-home font-display text-sm font-bold text-white tabular-nums shadow",
                  fresh && "border-success ring-2 ring-success",
                  sel && "ring-4 ring-warning",
                )}
              >
                {fresh ? "↑" : (p.shirtNumber ?? "–")}
                {cond !== undefined && (
                  <ConditionTag
                    value={cond}
                    className="absolute -top-1.5 -right-3 rounded-full bg-background/90 px-1 shadow"
                  />
                )}
                {/* Kondisyonla aynı yanda: komşunun etiketiyle çakışmaz (sıkışık dizilişler). */}
                {rate !== undefined && (
                  <RatingTag value={rate} className="absolute -right-3 -bottom-0.5" />
                )}
              </span>
              <span className="max-w-full truncate rounded bg-black/50 px-1 text-[11px] leading-4 text-white">
                {p.lastName}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
  const benchWindow = (
    <section
      aria-label="Yedekler"
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-2",
        row && "shrink-0",
      )}
    >
      <h3 className="text-sm font-semibold">
        Yedekler <span className="font-normal text-muted">{Math.max(0, subsLeft)} hak kaldı</span>
      </h3>
      {draft.bench.length === 0 ? (
        <p className="text-xs text-muted">Yedek kalmadı.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {benchOrder.map((id) => {
            const p = byId.get(id);
            if (!p) return null;
            return (
              <li key={id}>
                <BenchRow
                  player={p}
                  condition={condition(id)}
                  selected={inId === id}
                  disabled={!canSub}
                  onClick={() => pick({ kind: "bench", id })}
                  dnd={dnd({ kind: "bench", id })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
  const hintLine = hint && (
    <p className="text-sm" aria-live="polite">
      {hint}
    </p>
  );
  const queue = subs.length > 0 && <QueuedSubs form={form} name={name} />;

  // Geniş ekranda alt alta; telefonda saha solda tam yükseklikte, gerisi sağ sütunda.
  if (row) {
    return (
      <div className="flex min-h-0 flex-1 gap-3">
        {pitchWindow}
        {/* Sütun bütün olarak kayar; gönder satırı hep altta görünür. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto">
          {queue}
          {hintLine}
          {benchWindow}
          <LiveTacticStatusLine status={status} compact />
          <div className="flex-1" aria-hidden />
          <LiveTacticSendBar form={form} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <LiveTacticStatusLine status={status} compact />
      <FormationStrip form={form} />
      {pitchWindow}
      {hintLine}
      {queue}
      {benchWindow}
      <LiveTacticSendBar form={form} />
    </div>
  );
}

/** Diziliş düğmeleri: dokununca sahadaki yerleşim hemen değişir, gönderene kadar geri alınabilir. */
function FormationStrip({ form, className }: { form: LiveTacticDraft; className?: string }) {
  const { draft, status, players } = form;
  const disabled = !status.open || form.send.isPending;
  // Sahadaki diziliş hep ilk sırada: listeyi kaydırınca da dönülecek yer bellidir.
  const list = [status.formation, ...FORMATIONS.filter((f) => f !== status.formation)];
  return (
    <div
      role="group"
      aria-label="Diziliş"
      className={cn("flex min-w-0 shrink-0 gap-1.5 overflow-x-auto pb-1", className)}
    >
      {list.map((f) => (
        <button
          key={f}
          type="button"
          disabled={disabled}
          aria-pressed={draft.formation === f}
          onClick={() => form.setDraft(changeFormation(draft, f, players))}
          className={cn(
            "min-h-11 shrink-0 rounded-md border px-3 font-display text-sm font-bold whitespace-nowrap tabular-nums disabled:opacity-60",
            draft.formation === f
              ? "border-home bg-home text-white"
              : "border-border bg-surface hover:bg-surface-2",
          )}
        >
          {f}
        </button>
      ))}
    </div>
  );
}

/** Dar alanda kısa ad: forma numarası ve soyadı. */
function shortName(players: PlayerPublic[]) {
  return (id: string) => {
    const p = players.find((x) => x.id === id);
    return p ? `${p.shirtNumber ?? "–"} ${p.lastName}` : id;
  };
}

/** Kondisyon yüzdesi; %85 altı sarı (Kadrolar paneliyle aynı eşik). */
function ConditionTag({ value, className }: { value: number; className?: string }) {
  const low = value < CONDITION_WARNING_BELOW;
  return (
    <span
      aria-hidden
      className={cn(
        "font-sans text-[11px] leading-4 tabular-nums",
        low ? "font-semibold text-warning" : "font-normal text-foreground",
        className,
      )}
    >
      %{value}
    </span>
  );
}

/** Maç puanı etiketi; renkler rapordaki gibi (7 ve üstü yeşil, 6 altı kırmızı). */
const RATING_TAG_CLASS = {
  good: "bg-success text-background",
  ok: "bg-background/90 text-foreground",
  poor: "bg-danger text-background",
} as const;

function RatingTag({ value, className }: { value: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "rounded-full px-1 font-sans text-[11px] leading-4 font-semibold tabular-nums shadow",
        RATING_TAG_CLASS[ratingTone(value)],
        className,
      )}
    >
      {value.toFixed(1)}
    </span>
  );
}

function BenchRow({
  player,
  condition,
  selected,
  disabled,
  onClick,
  dnd,
}: {
  player: PlayerPublic;
  /** Maça giriş kondisyonu (yedekte düşmez); bilinmiyorsa yok. */
  condition?: number;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
  dnd: object;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      {...dnd}
      className={cn(
        "flex min-h-11 w-full items-center gap-2 rounded-md border bg-background px-2 text-left text-sm disabled:opacity-60",
        selected ? "border-warning ring-2 ring-warning" : "border-border hover:bg-surface-2",
      )}
    >
      <span className="w-5 text-center font-display font-bold text-muted tabular-nums">
        {player.shirtNumber ?? "–"}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {player.firstName} {player.lastName}
      </span>
      <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
      {condition !== undefined && (
        <>
          <ConditionTag value={condition} className="w-8 text-right text-xs" />
          <span className="sr-only">Kondisyon %{condition}</span>
        </>
      )}
      <AbilityBadge value={player.currentAbility} size="sm" />
    </button>
  );
}

/**
 * Telefonda (sahne tam ekranken) yan sütundaki "Değişiklik" düğmesi: iki pencere soldan açılan
 * panelde yan yana görünür.
 */
export function LiveSubButton({ layout = "stage" }: { layout?: StageButtonLayout }) {
  const form = useLiveTacticDraft();
  const [open, setOpen] = useState(false);
  if (!form) return null;
  return (
    <>
      <button
        type="button"
        aria-label="Oyuncu değişikliği"
        onClick={() => setOpen(true)}
        className={stageButtonClass(layout)}
      >
        <ArrowLeftRight className="size-4" aria-hidden />
        Değişiklik
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="sheet-backdrop absolute inset-0 bg-black/60"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Oyuncu değişikliği"
            className="drawer-left relative flex h-full w-full max-w-3xl flex-col gap-2 overflow-hidden border-r border-border bg-background p-3"
          >
            <div className="flex shrink-0 items-center gap-3">
              <h2 className="font-display text-lg font-bold max-sm:sr-only">Değişiklik</h2>
              <FormationStrip form={form} className="flex-1 shrink pb-0" />
              <Button variant="ghost" size="icon" aria-label="Kapat" onClick={() => setOpen(false)}>
                <X />
              </Button>
            </div>
            <LiveSubBoard arrangement="row" />
          </div>
        </div>
      )}
    </>
  );
}
