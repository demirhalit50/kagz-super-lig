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
  onClose,
}: {
  a: PlayerPublic;
  b: PlayerPublic;
  statusA?: PlayerCondition;
  statusB?: PlayerCondition;
  onSwap: () => void;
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
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border">
            <th className="py-1 text-left align-top font-normal">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Kapat"
                onClick={onClose}
                className="-mt-2 -ml-2"
              >
                <X />
              </Button>
            </th>
            <PlayerHead player={a} />
            <PlayerHead player={b} />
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
      <AttributeRadar player={a} compare={b} />
      <p className="flex justify-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-home" aria-hidden />
          {a.lastName}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-away" aria-hidden />
          {b.lastName}
        </span>
      </p>
      <Button onClick={onSwap} className="w-full">
        <ArrowLeftRight /> Yer değiştir
      </Button>
    </section>
  );
}

function PlayerHead({ player }: { player: PlayerPublic }) {
  return (
    <th className="max-w-20 py-1 pl-2 text-right font-semibold">
      <span className="block truncate text-sm">{player.lastName}</span>
      <span className="block font-normal text-muted">{POSITION_LABELS[player.position]}</span>
    </th>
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
