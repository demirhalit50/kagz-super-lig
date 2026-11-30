import type { PlayerPublic } from "@kagz/shared";
import { PlayerCard } from "./PlayerCard";
import { SquadTable } from "./SquadTable";

/** Kadro: mobilde kart listesi, masaüstünde (md+) tablo. */
export function SquadView({ players }: { players: PlayerPublic[] }) {
  if (players.length === 0) {
    return <p className="text-sm text-muted">Kadroda oyuncu yok.</p>;
  }
  return (
    <>
      <ul className="flex flex-col gap-2 md:hidden" data-testid="squad-cards">
        {players.map((p) => (
          <li key={p.id}>
            <PlayerCard player={p} />
          </li>
        ))}
      </ul>
      <div
        className="hidden rounded-lg border border-border bg-surface md:block"
        data-testid="squad-table"
      >
        <SquadTable players={players} />
      </div>
    </>
  );
}
