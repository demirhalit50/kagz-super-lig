import {
  ATTRIBUTE_LABELS,
  formLabel,
  playerMoraleLabel,
  POSITION_LABELS,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { ArrowLeftRight, X } from "lucide-react";
import type { ReactNode } from "react";
import { AbilityBadge } from "@/components/AbilityBadge";
import { Button } from "@/components/ui/button";
import { AttributeRadar } from "@/features/player/AttributeRadar";
import { AttributeGroups, orderedGroups } from "@/features/squad/PlayerSheet";
import { attributeTone, fullName, readAttribute } from "@/features/squad/player-utils";
import { displayAttribute } from "@/lib/attribute-scale";
import { cn } from "@/lib/utils";

/**
 * Dizilimde seçilen oyuncunun bilgisi (tek dokunuş). İkinci bir oyuncuya dokununca
 * `PlayerComparison` açılır. İkisi de dar ve sıkı: masaüstünde sahanın yanında durur.
 */
export function PlayerInfo({
  player,
  status,
  onClose,
  children,
  attributesCollapsed = false,
}: {
  player: PlayerPublic;
  status?: PlayerCondition;
  onClose: () => void;
  /** Başlıkla özellikler arasına (ör. hızlı değişiklik listesi). */
  children?: ReactNode;
  /** Özellikler kapalı başlar ("Özellikler" ile açılır): taktikte önce değişiklik listesi. */
  attributesCollapsed?: boolean;
}) {
  return (
    <section
      aria-label={`${fullName(player)} özellikleri`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{fullName(player)}</h3>
          <p className="text-xs text-muted">
            {POSITION_LABELS[player.position]} · {player.age} yaş
            {status &&
              ` · Form ${formLabel(status.form)} · Moral ${playerMoraleLabel(status.morale.level)} · %${status.condition}`}
          </p>
        </div>
        <AbilityBadge
          value={player.currentAbility}
          label={`MY ${player.currentAbility}`}
          className="ml-auto self-center"
        />
        <Button variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
          <X />
        </Button>
      </div>
      {attributesCollapsed && (
        <>
          <AttributeRadar player={player} className="max-w-64" />
          <p className="text-center text-xs text-muted">Kıyaslamak için ikinci oyuncuyu seç.</p>
        </>
      )}
      {children}
      {attributesCollapsed ? (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-muted hover:text-foreground">
            Özellikler
          </summary>
          <AttributeGroups player={player} compact />
        </details>
      ) : (
        <AttributeGroups player={player} compact />
      )}
    </section>
  );
}

/** İki oyuncunun özellikleri yan yana; üstün olan değer vurgulanır. */
export function PlayerComparison({
  a,
  b,
  statusA,
  statusB,
  onSwap,
  onBack,
  onClose,
}: {
  a: PlayerPublic;
  b: PlayerPublic;
  statusA?: PlayerCondition;
  statusB?: PlayerCondition;
  onSwap?: () => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const rows: { label: string; a: number; b: number }[] = [
    { label: "MY", a: a.currentAbility, b: b.currentAbility },
    { label: "Yaş", a: a.age, b: b.age },
    ...(statusA && statusB
      ? [{ label: "Kondisyon %", a: statusA.condition, b: statusB.condition }]
      : []),
  ];
  return (
    <section
      aria-label="Oyuncu karşılaştırması"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Oyuncu karşılaştırması</h3>
        <Button variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PlayerHead player={a} />
        <PlayerHead player={b} dashed />
      </div>
      <AttributeRadar player={a} compare={b} className="max-w-64" />
      <div className="flex gap-2">
        {onBack && (
          <Button variant="ghost" onClick={onBack} className="flex-1">
            Başka seç
          </Button>
        )}
        {onSwap && (
          <Button onClick={onSwap} className="flex-1">
            <ArrowLeftRight /> Yer değiştir
          </Button>
        )}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr>
            <th scope="col" className="text-left text-muted">
              Özellik
            </th>
            <th scope="col" className="text-right text-home">
              {a.lastName}
            </th>
            <th scope="col" className="text-right text-away">
              {b.lastName}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <CompareRow key={r.label} label={r.label} a={r.a} b={r.b} ranked={r.label !== "Yaş"} />
          ))}
          {orderedGroups(a).map((g) => (
            <GroupRows key={g.title} title={g.title} keys={g.keys} a={a} b={b} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PlayerHead({ player, dashed = false }: { player: PlayerPublic; dashed?: boolean }) {
  return (
    <div className="min-w-0 rounded-md bg-background p-2 text-xs">
      <div className={cn("font-semibold break-words", dashed ? "text-away" : "text-home")}>
        <span
          aria-hidden
          className={cn(
            "mr-1 inline-block w-4 border-t-2 border-current align-middle",
            dashed && "border-dashed",
          )}
        />
        {fullName(player)}
      </div>
      <div className="mt-1 text-muted">
        {POSITION_LABELS[player.position]} · MY {player.currentAbility}
      </div>
    </div>
  );
}

function GroupRows({
  title,
  keys,
  a,
  b,
}: {
  title: string;
  keys: readonly Parameters<typeof readAttribute>[1][];
  a: PlayerPublic;
  b: PlayerPublic;
}) {
  return (
    <>
      <tr>
        <th
          colSpan={3}
          className="pt-2 pb-0.5 text-left text-[11px] font-semibold tracking-wide text-muted uppercase"
        >
          {title}
        </th>
      </tr>
      {keys.map((k) => (
        <CompareRow
          key={k}
          label={ATTRIBUTE_LABELS[k]}
          a={readAttribute(a.attributes, k)}
          b={readAttribute(b.attributes, k)}
          tone
        />
      ))}
    </>
  );
}

function CompareRow({
  label,
  a,
  b,
  tone,
  ranked = true,
}: {
  label: string;
  a: number;
  b: number;
  /** Özellik satırı: renklendirilir ve 100 üzerinden yazılır. */
  tone?: boolean;
  /** Yüksek olan daha iyi mi (yaşta iyi ya da kötü yok: vurgu yapılmaz). */
  ranked?: boolean;
}) {
  const better = !ranked || a === b ? null : a > b ? "a" : "b";
  const cell = (v: number, side: "a" | "b") => (
    <td
      className={cn(
        "py-0.5 text-right tabular-nums",
        tone && attributeTone(v),
        better === side ? "font-bold" : "font-normal",
      )}
    >
      {better === side && <span className="sr-only">daha iyi: </span>}
      {tone ? displayAttribute(v) : v}
      {better === side && (
        <span aria-hidden className="ml-0.5 text-[11px] text-success">
          ▲
        </span>
      )}
    </td>
  );
  return (
    <tr className="border-b border-border/50">
      <th scope="row" className="py-0.5 text-left font-normal text-muted">
        {label}
      </th>
      {cell(a, "a")}
      {cell(b, "b")}
    </tr>
  );
}
