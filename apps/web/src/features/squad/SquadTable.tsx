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
import { cn } from "@/lib/utils";
import { attributeTone, fullName, readAttribute } from "./player-utils";

const COLUMNS = [
  { key: "passing", label: "Pas" },
  { key: "shooting", label: "Şut" },
  { key: "dribbling", label: "Drb" },
  { key: "tackling", label: "Müd" },
  { key: "pace", label: "Hız" },
  { key: "stamina", label: "Kon" },
] as const;

/** Masaüstü kadro tablosu. */
export function SquadTable({ players }: { players: PlayerPublic[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10 text-center">No</TableHead>
          <TableHead>Oyuncu</TableHead>
          <TableHead>Mevki</TableHead>
          <TableHead className="text-right">Yaş</TableHead>
          <TableHead className="text-right">MY</TableHead>
          <TableHead className="text-right">PO</TableHead>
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
            <TableCell className="font-medium">{fullName(p)}</TableCell>
            <TableCell>
              <Badge variant="outline">{POSITION_LABELS[p.position]}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{p.age}</TableCell>
            <TableCell className="text-right font-display font-bold tabular-nums">
              {p.currentAbility}
            </TableCell>
            <TableCell className="text-right text-muted tabular-nums">
              {p.potentialRange.min}–{p.potentialRange.max}
            </TableCell>
            {COLUMNS.map((c) => {
              const v = readAttribute(p.attributes, c.key);
              return (
                <TableCell key={c.key} className={cn("text-right tabular-nums", attributeTone(v))}>
                  {v}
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
