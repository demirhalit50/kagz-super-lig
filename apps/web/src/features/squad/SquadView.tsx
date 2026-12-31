import type { PlayerPublic } from "@kagz/shared";
import { useCallback, useState, type ReactNode } from "react";
import { portraitSlots } from "./portrait-pool";
import { RosterPhotos } from "./RosterPhoto";
import { PlayerTile } from "./PlayerTile";
import { PlayerSheet } from "./PlayerSheet";
import type { StatusMap } from "./PlayerStatus";
import { SquadTable } from "./SquadTable";
import { StatusLegend } from "./StatusLegend";

export interface SquadSection {
  key: string;
  title: string;
  /** Başlığın yanındaki kısa bilgi (ör. "4-3-3" ya da "5 / 7"). */
  meta?: string;
  players: PlayerPublic[];
}

/**
 * Kadro: mobilde yüzlü kartlar (üç sütun), masaüstünde (md+) tablo. Bölüm verilirse (ilk 11, yedekler, kadro
 * dışı) her biri ayrı başlıkla gösterilir. Bir oyuncuya dokununca oyuncu kartı açılır.
 */
export function SquadView({
  players,
  sections,
  notes,
  status,
  sheetFooter,
}: {
  players: PlayerPublic[];
  sections?: SquadSection[];
  /** Oyuncu id → kısa görev notu. */
  notes?: Record<string, string>;
  /** Günün formu ve kondisyon (yalnızca kendi kulübünde). */
  status?: StatusMap;
  /** Oyuncu kartının altına eklenecek içerik (ör. "Taktikte değiştir" bağlantısı). */
  sheetFooter?: ReactNode | ((player: PlayerPublic) => ReactNode);
}) {
  const [cards, setCards] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const close = useCallback(() => setOpenId(null), []);
  const open = players.find((p) => p.id === openId);

  if (players.length === 0) {
    return <p className="text-sm text-muted">Kadroda oyuncu yok.</p>;
  }

  const list: SquadSection[] = sections ?? [{ key: "all", title: "", players }];

  return (
    <RosterPhotos.Provider value={portraitSlots(players)}>
      <div className="manager-toggle hidden md:flex" role="group" aria-label="Kadro görünümü">
        <button type="button" aria-pressed={!cards} onClick={() => setCards(false)}>
          Tablo
        </button>
        <button type="button" aria-pressed={cards} onClick={() => setCards(true)}>
          Portreler
        </button>
      </div>
      <div
        className={cards ? "flex flex-col gap-5" : "flex flex-col gap-5 md:hidden"}
        data-testid="squad-cards"
      >
        {list.map((s) => (
          <Section key={s.key} section={s}>
            <ul className="grid grid-cols-3 gap-2 md:grid-cols-4 xl:grid-cols-6">
              {s.players.map((p) => (
                <li key={p.id}>
                  <PlayerTile
                    player={p}
                    note={notes?.[p.id]}
                    status={status?.[p.id]}
                    onOpen={() => setOpenId(p.id)}
                  />
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
      <div className={cards ? "hidden" : "hidden flex-col gap-5 md:flex"} data-testid="squad-table">
        {list.map((s) => (
          <Section key={s.key} section={s}>
            <div className="rounded-lg border border-border bg-surface">
              <SquadTable
                players={s.players}
                notes={notes}
                status={status}
                onOpen={(p) => setOpenId(p.id)}
              />
            </div>
          </Section>
        ))}
      </div>

      {status && <StatusLegend className="mt-4" />}

      {open && (
        <PlayerSheet
          player={open}
          note={notes?.[open.id]}
          status={status?.[open.id]}
          footer={typeof sheetFooter === "function" ? sheetFooter(open) : sheetFooter}
          onClose={close}
        />
      )}
    </RosterPhotos.Provider>
  );
}

function Section({ section, children }: { section: SquadSection; children: ReactNode }) {
  if (!section.title) return <>{children}</>;
  return (
    <section aria-label={section.title}>
      <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
        {section.title}
        <span className="font-normal text-muted">
          {section.meta ?? `${section.players.length} oyuncu`}
        </span>
      </h2>
      {section.players.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted">
          Bu bölümde oyuncu yok.
        </p>
      ) : (
        children
      )}
    </section>
  );
}
