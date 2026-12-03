import {
  ATTRIBUTE_LABELS,
  formLabel,
  POSITION_LABELS,
  type PlayerCondition,
  type PlayerPublic,
} from "@kagz/shared";
import { ArrowLeftRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AttributeGroups, orderedGroups } from "@/features/squad/PlayerSheet";
import { attributeTone, fullName, readAttribute } from "@/features/squad/player-utils";
import { cn } from "@/lib/utils";

/**
 * Dizilimde seçilen oyuncunun bilgisi (tek dokunuş). İkinci bir oyuncuya dokununca
 * `PlayerComparison` açılır.
 */
export function PlayerInfo({
  player,
  status,
  onClose,
}: {
  player: PlayerPublic;
  status?: PlayerCondition;
  onClose: () => void;
}) {
  return (
    <section
      aria-label={`${fullName(player)} özellikleri`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{fullName(player)}</h3>
          <p className="text-xs text-muted">
            {POSITION_LABELS[player.position]} · {player.age} yaş · MY{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {player.currentAbility}
            </span>
            {status && ` · Form ${formLabel(status.form)} · Kondisyon %${status.condition}`}
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
          <X />
        </Button>
      </div>
      <AttributeGroups player={player} />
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
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">Karşılaştırma</h3>
        <Button variant="ghost" size="icon" aria-label="Kapat" onClick={onClose}>
          <X />
        </Button>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="w-[40%] py-1.5 text-left font-normal text-muted">Özellik</th>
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
      <div className="flex flex-wrap gap-2">
        <Button onClick={onSwap}>
          <ArrowLeftRight /> Yer değiştir
        </Button>
        <Button variant="outline" onClick={onClose}>
          Vazgeç
        </Button>
      </div>
    </section>
  );
}

function PlayerHead({ player }: { player: PlayerPublic }) {
  return (
    <th className="py-1.5 text-right font-semibold">
      <span className="block truncate">{player.lastName}</span>
      <span className="block text-xs font-normal text-muted">
        {POSITION_LABELS[player.position]}
      </span>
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
          className="pt-3 pb-1 text-left text-xs font-semibold tracking-wide text-muted uppercase"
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
  tone?: boolean;
  /** Yüksek olan daha iyi mi (yaşta iyi ya da kötü yok: vurgu yapılmaz). */
  ranked?: boolean;
}) {
  const better = !ranked || a === b ? null : a > b ? "a" : "b";
  const cell = (v: number, side: "a" | "b") => (
    <td
      className={cn(
        "py-1 text-right tabular-nums",
        tone && attributeTone(v),
        better === side ? "font-bold" : "font-normal",
      )}
    >
      {better === side && <span className="sr-only">daha iyi: </span>}
      {v}
      {better === side && (
        <span aria-hidden className="ml-1 text-success">
          ▲
        </span>
      )}
    </td>
  );
  return (
    <tr className="border-b border-border/50">
      <th scope="row" className="py-1 text-left font-normal text-muted">
        {label}
      </th>
      {cell(a, "a")}
      {cell(b, "b")}
    </tr>
  );
}
