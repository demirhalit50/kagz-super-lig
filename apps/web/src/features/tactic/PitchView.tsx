import {
  CONDITION_WARNING_BELOW,
  FORMATION_LAYOUTS,
  formLabel,
  playerMoraleLabel,
  POSITION_LABELS,
  type KitDesign,
  type PlayerPublic,
  type Position,
} from "@kagz/shared";
import { useState, type DragEvent, type PointerEvent } from "react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { PlayerKit } from "@/components/Kit";
import { FormMark, type StatusMap } from "@/features/squad/PlayerStatus";
import { fromDesign } from "@/features/goal3d/kit";
import { usePortrait } from "@/features/squad/SquadPortrait";
import { cn } from "@/lib/utils";
import { isOutOfPosition, positionPenalty, type LineupDraft, type Spot } from "./lineup-editor";

export interface Dnd {
  draggable: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  /** Dokunmatik ekranda basılı tutup sürükleme (bkz. LineupEditor › useTouchDrag). */
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
}

/**
 * İlk 11 sahası (alt taraf kendi kalemiz, hücum yukarı). Oyuncular kulübün formasıyla (yüklenen ön
 * yüz görseli varsa o; göğüste forma numarası) çizilir; sağ üstte renkli güç (MY), altında soyadı ve kondisyon çubuğu. Oyuncu yer
 * değiştirince ya da formasyon değişince yeni yerine kayarak gider ("hareketi azalt" açıksa
 * atlar); yedekten giren oyuncu belirerek gelir.
 */
export function PitchView({
  draft,
  players,
  status,
  kit,
  isSelected,
  gainFor,
  onPick,
  dnd,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  status?: StatusMap;
  kit: KitDesign;
  isSelected: (spot: Spot) => boolean;
  /** Seçili yedek ya da kadro dışı oyuncu bu yuvaya girerse güç farkı (null: giremez). */
  gainFor?: (slotIndex: number) => number | null;
  onPick: (spot: Spot) => void;
  dnd: (spot: Spot) => Dnd;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const [shirts, setShirts] = useState(false);
  const layout = FORMATION_LAYOUTS[draft.formation];
  return (
    <div className="min-w-0">
      <div className="manager-toggle flex" role="group" aria-label="Saha görünümü">
        <button type="button" aria-pressed={!shirts} onClick={() => setShirts(false)}>
          Yüzler
        </button>
        <button type="button" aria-pressed={shirts} onClick={() => setShirts(true)}>
          Formalar
        </button>
      </div>
      <div
        // Saha kaydet çubuğunun üstüne sığar. Telefonda genişlik tamdır, kısa ekranda boy üst çubukla
        // kaydet çubuğunun arasına sığacak kadar kısalır (en az 24rem). Masaüstünde boy ekrana göre
        // seçilir (28rem–43.25rem), genişlik en-boy oranından gelir.
        className="manager-pitch relative mx-auto aspect-[68/92] w-full max-w-lg overflow-hidden rounded-lg border border-border bg-[#14301f] max-md:max-h-[max(24rem,calc(100dvh_-_15.5rem_-_var(--voice-bar,0px)_-_env(safe-area-inset-bottom)))] md:h-[clamp(28rem,calc(100dvh_-_23rem_-_var(--voice-bar-md,0px)),43.25rem)] md:w-auto md:max-w-full"
        role="group"
        aria-label={`İlk 11, ${draft.formation}`}
      >
        <PitchStripes />
        <PitchLines />
        {/* Oyuncular içteki alana yerleşir: isim ve etiketler sahanın kenarından taşmasın. */}
        <div className="absolute inset-x-8 top-9 bottom-12">
          {layout.map((slot, i) => {
            const id = draft.slots[i];
            const p = id ? byId.get(id) : undefined;
            const spot: Spot = { kind: "slot", index: i };
            const off = !!p && isOutOfPosition(p.position, slot.position);
            const st = p ? status?.[p.id] : undefined;
            const selected = isSelected(spot);
            return (
              <button
                // Oyuncuya bağlı anahtar: yer değiştiren oyuncu yeni yerine kayar.
                key={p ? p.id : `empty-${i}`}
                type="button"
                {...dnd(spot)}
                data-spot={JSON.stringify(spot)}
                onClick={() => onPick(spot)}
                aria-pressed={selected}
                aria-label={`${POSITION_LABELS[slot.position]} yuvası: ${p ? `${p.firstName} ${p.lastName}` : "boş"}${off ? ", mevki dışı" : ""}${p ? `, güç ${p.currentAbility}` : ""}${st ? `, form ${formLabel(st.form)}, moral ${playerMoraleLabel(st.morale.level)}, kondisyon %${st.condition}` : ""}`}
                className="pitch-glide group absolute flex w-[4.25rem] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 outline-none"
                style={{
                  left: `${Math.min(100, Math.max(0, slot.y * 100))}%`,
                  top: `${Math.min(100, Math.max(0, 100 - (slot.x / 0.66) * 100))}%`,
                }}
              >
                <span
                  className={cn(
                    "relative flex size-12 items-center justify-center rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-primary",
                    selected && "bg-warning/30 ring-2 ring-warning",
                  )}
                >
                  {p ? (
                    <span key={p.id} className="pitch-pop flex">
                      {shirts ? (
                        <PlayerKit
                          kit={kit}
                          number={p.shirtNumber ?? undefined}
                          className="size-11 drop-shadow-md"
                        />
                      ) : (
                        <PlayerFace player={p} kit={kit} />
                      )}
                    </span>
                  ) : (
                    <span className="flex size-10 items-center justify-center rounded-full border-2 border-dashed border-white/60 font-display text-[11px] font-bold text-white/80">
                      {POSITION_LABELS[slot.position]}
                    </span>
                  )}
                  {p && (
                    <span className="absolute -top-1 -left-1 rounded bg-black/70 px-1 font-display text-[10px] leading-4 font-bold text-white/90">
                      {POSITION_LABELS[slot.position]}
                    </span>
                  )}
                  {p && (
                    <AbilityBadge
                      value={p.currentAbility}
                      size="sm"
                      className="absolute -top-1 -right-1 shadow-sm"
                    />
                  )}
                  {p && <SlotPenalty player={p.position} slot={slot.position} />}
                  {gainFor && <GainBadge gain={gainFor(i)} />}
                </span>
                {p && (
                  <span className="flex max-w-full items-center gap-0.5 rounded bg-black/70 px-1 text-[11px] leading-4 text-white">
                    {st && st.form !== 0 && <FormMark form={st.form} className="text-[11px]" />}
                    <span className="truncate">{p.lastName}</span>
                  </span>
                )}
                {st && (
                  <span
                    className="flex items-center gap-1 rounded bg-black/60 px-1"
                    aria-hidden="true"
                    data-testid="pitch-condition"
                  >
                    <span className="h-1 w-7 overflow-hidden rounded-full bg-white/20">
                      <span
                        className={cn(
                          "block h-full rounded-full",
                          st.condition < CONDITION_WARNING_BELOW ? "bg-warning" : "bg-success",
                        )}
                        style={{ width: `${st.condition}%` }}
                      />
                    </span>
                    <span
                      className={cn(
                        "font-display text-[10px] leading-3 font-bold tabular-nums",
                        st.condition < CONDITION_WARNING_BELOW ? "text-warning" : "text-white/90",
                      )}
                    >
                      %{st.condition}
                    </span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Sahadaki ve yedek şeridindeki oyuncu: 3D yüzü (kulübün formasıyla); yüz hazır olana kadar ya da
 * WebGL yoksa forma simgesi ve numarası.
 */
export function PlayerFace({
  player,
  kit,
  className,
}: {
  player: PlayerPublic;
  kit: KitDesign;
  className?: string;
}) {
  const { ref, url } = usePortrait(player.id, player.position, fromDesign(kit));
  return (
    <span
      ref={ref}
      className={cn(
        "relative grid size-12 place-items-center overflow-hidden rounded-full",
        url && "border-2 border-white/80 bg-background shadow-md",
        className,
      )}
    >
      {url ? (
        <img alt="" src={url} className="size-full origin-top scale-125 object-cover object-top" />
      ) : (
        <PlayerKit
          kit={kit}
          number={player.shirtNumber ?? undefined}
          className="size-11 text-black drop-shadow-md"
        />
      )}
    </span>
  );
}

/** Seçili oyuncu bu yuvaya girerse güç farkı: yeşil artı, kırmızı eksi. */
function GainBadge({ gain }: { gain: number | null }) {
  if (gain === null) return null;
  return (
    <span
      className={cn(
        "absolute -bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full px-1.5 font-display text-xs leading-5 font-bold shadow-md",
        gain > 0
          ? "bg-success text-background"
          : gain < 0
            ? "bg-danger text-background"
            : "bg-surface-3 text-foreground",
      )}
    >
      {gain > 0 ? `+${gain}` : gain < 0 ? `−${-gain}` : "±0"}
    </span>
  );
}

/** Çim şeritleri (süs). */
export function PitchStripes() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(180deg,rgba(255,255,255,0.035)_0_10%,transparent_10%_20%)]"
    />
  );
}

export function PitchLines() {
  return (
    <svg
      viewBox="0 0 68 70"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full"
      aria-hidden="true"
    >
      <g fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="0.4">
        {/* Orta çizgi ve orta yuvarlak (x = 0.5 → üstten ~%24) */}
        <line x1="0" y1="17" x2="68" y2="17" />
        <circle cx="34" cy="17" r="9.15" />
        {/* Ceza sahası ve kale alanı (alt) */}
        <rect x="13.84" y="53.5" width="40.32" height="16.5" />
        <rect x="24.84" y="64.5" width="18.32" height="5.5" />
      </g>
    </svg>
  );
}

/**
 * Formanın sağ alt köşesinde, oyuncu kendi mevkisinde değilse otomatik dizilimin kullandığı ceza
 * (mesafeye göre −3 / −6 / −12 / −18 / −25, GAME_DESIGN › Mevki dışı oynama; kaleci yuvası ×).
 */
export function SlotPenalty({ player, slot }: { player: Position; slot: Position }) {
  const pen = positionPenalty(player, slot);
  if (pen === 0) return null;
  return (
    <span
      className="absolute -right-1 -bottom-1 rounded bg-warning px-1 text-[11px] leading-4 font-semibold text-black tabular-nums"
      aria-label={`Kendi mevkisi ${POSITION_LABELS[player]}, ceza ${pen >= 1000 ? "kaleci değil" : pen}`}
    >
      {pen >= 1000 ? "×" : `−${pen}`}
    </span>
  );
}
