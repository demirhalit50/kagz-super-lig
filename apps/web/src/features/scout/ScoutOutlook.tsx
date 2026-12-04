import type { ClubScout } from "@kagz/shared";
import { ChevronRight, Telescope } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Fact } from "@/features/squad/PlayerSheet";
import { displayAttribute } from "@/lib/attribute-scale";

const percent = (p: number) =>
  `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(p * 100)}`;

/** Sezon başında gelecek gençlerin beklenen kalitesi (sayılar sunucudan). */
export function ScoutOutlookFacts({ outlook }: { outlook: ClubScout["outlook"] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      <Fact label="Gelecek genç" value={outlook.intakeCount} small />
      <Fact label="Ort. potansiyel" value={Math.round(outlook.averagePotential)} small />
      <Fact label="Wonderkid / genç" value={percent(outlook.wonderkidChance)} small />
    </dl>
  );
}

/** PAF sayfasında: avcın ve gelecek gençler; avcı sayfasına bağlantı. */
export function ScoutOutlookCard({ data }: { data: ClubScout }) {
  const { scout, outlook } = data;
  return (
    <Link to="/scout" aria-label="Yetenek avcısı ve gelecek gençler">
      <Card className="flex flex-col gap-3 p-4 transition-colors hover:bg-surface-2">
        <div className="flex items-center gap-3">
          <Telescope className="size-6 shrink-0 text-home" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Gelecek sezonun gençleri</p>
            <p className="truncate text-sm text-muted">
              {scout
                ? `Avcın ${scout.firstName} ${scout.lastName}, yetenek ${displayAttribute(scout.ability)}`
                : "Avcın yok: gençler en zayıf seviyede gelir"}
            </p>
          </div>
          <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
        </div>
        <ScoutOutlookFacts outlook={outlook} />
      </Card>
    </Link>
  );
}
