import { nationality } from "./portrait-pool";
import { SquadPortrait } from "./SquadPortrait";
import { AvailabilityTags } from "@/features/squad/Availability";
import { PlayingTimeTag } from "@/features/squad/PlayingTime";
import { LoanTag } from "@/features/squad/LoanTag";
import { NickTag } from "@/features/trolls/effects";
import { PERSONALITY_LABELS, POSITION_LABELS, type PlayerPublic } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SeasonRatingBadge } from "@/features/match/RatingBadge";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { attributeTone, fullName, readAttribute } from "./player-utils";
import { displayAttribute } from "@/lib/attribute-scale";
import { ConditionMeter, FormMark, MoraleMark, type StatusMap } from "./PlayerStatus";
import { AbilityBadge } from "@/components/AbilityBadge";

const COLUMNS = [
  { key: "passing", label: "Pas" },
  { key: "shooting", label: "Şut" },
  { key: "dribbling", label: "Drb" },
  { key: "tackling", label: "Müd" },
  { key: "pace", label: "Hız" },
  { key: "stamina", label: "Kon" },
] as const;

/** Masaüstü kadro tablosu. `notes` verilirse "Görev" sütunu, `onOpen` verilirse isim düğmesi eklenir. */
export function SquadTable({
  players,
  notes,
  status,
  onOpen,
}: {
  players: PlayerPublic[];
  notes?: Record<string, string>;
  /** Verilirse "Form" ve "Kon." sütunları eklenir (yalnızca kendi kulübünde). */
  status?: StatusMap;
  onOpen?: (player: PlayerPublic) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10 text-center">No</TableHead>
          <TableHead>Oyuncu</TableHead>
          <TableHead>Mevki</TableHead>
          {notes && <TableHead>Görev</TableHead>}
          {status && <TableHead className="text-center">Form</TableHead>}
          {status && <TableHead className="text-center">Moral</TableHead>}
          {status && <TableHead>Kondisyon</TableHead>}
          <TableHead className="text-right">Yaş</TableHead>
          <TableHead className="text-right">MY</TableHead>
          <TableHead className="text-right">PO</TableHead>
          <TableHead className="text-center">Puan</TableHead>
          <TableHead className="text-right">Değer</TableHead>
          {COLUMNS.map((c) => (
            <TableHead key={c.key} className="text-right">
              {c.label}
            </TableHead>
          ))}
          <TableHead>Kişilik</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {players.map((p) => (
          <TableRow key={p.id}>
            <TableCell className="text-center text-muted tabular-nums">
              {p.shirtNumber ?? "–"}
            </TableCell>
            <TableCell className="font-medium">
              <div className="flex items-center gap-2">
                <SquadPortrait player={p} />
                <div>
                  {onOpen ? (
                    <button
                      type="button"
                      onClick={() => onOpen(p)}
                      className="-mx-2 min-h-11 rounded-md px-2 text-left hover:bg-surface-2"
                    >
                      {fullName(p)}
                    </button>
                  ) : (
                    fullName(p)
                  )}
                  <NickTag playerId={p.id} />
                  <span className="ml-1 text-xs text-muted">{nationality}</span>
                  <AvailabilityTags player={p} className="ml-1" />
                  <PlayingTimeTag player={p} className="ml-1" />
                  <LoanTag player={p} withOwner className="ml-1" />
                </div>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="outline">{POSITION_LABELS[p.position]}</Badge>
            </TableCell>
            {notes && <TableCell className="text-xs text-home">{notes[p.id] ?? ""}</TableCell>}
            {status && (
              <TableCell className="text-center">
                {status[p.id] && <FormMark form={status[p.id]!.form} />}
              </TableCell>
            )}
            {status && (
              <TableCell className="text-center">
                {status[p.id] && <MoraleMark level={status[p.id]!.morale.level} />}
              </TableCell>
            )}
            {status && (
              <TableCell>
                {status[p.id] && <ConditionMeter value={status[p.id]!.condition} />}
              </TableCell>
            )}
            <TableCell className="text-right tabular-nums">{p.age}</TableCell>
            <TableCell className="text-right">
              <AbilityBadge value={p.currentAbility} size="sm" />
            </TableCell>
            <TableCell className="text-right text-muted tabular-nums">
              {p.potentialRange.min}–{p.potentialRange.max}
            </TableCell>
            <TableCell className="text-center">
              <SeasonRatingBadge rating={p.seasonRating} />
            </TableCell>
            <TableCell className="text-right whitespace-nowrap tabular-nums">
              {p.marketValue !== undefined ? formatMoney(p.marketValue) : "–"}
            </TableCell>
            {COLUMNS.map((c) => {
              const v = readAttribute(p.attributes, c.key);
              return (
                <TableCell key={c.key} className={cn("text-right tabular-nums", attributeTone(v))}>
                  {displayAttribute(v)}
                </TableCell>
              );
            })}
            <TableCell className="text-muted">{PERSONALITY_LABELS[p.personality]}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
