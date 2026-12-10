import { ApiRequestError, type PlayerWage } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuction, useClubFinance, usePlayerContract } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

type Action = "renew" | "list" | "unlist" | "sell" | "release";

const ERRORS: Record<string, string> = {
  not_renewable: "Yalnızca sözleşmesinin son sezonundaki oyuncu yenilenir.",
  wage_cap_exceeded: "Maaş tavanı aşılıyor; yenilenemez.",
  insufficient_funds: "Tazminata bütçen yetmiyor.",
  squad_too_small: "A takımda en az 18 oyuncu kalmalı.",
  player_listed: "Havuzdaki oyuncu serbest bırakılamaz.",
  no_auction: "Açık ya da sıradaki bir transfer dönemi yok.",
  listing_closed: "Transfer dönemi kapandı.",
  already_listed: "Oyuncu zaten havuzda.",
  not_listed: "Oyuncu havuzda değil.",
  listing_started: "Dönem açıldı; havuzdan geri alınamaz.",
  not_first_team: "Yalnızca A takım oyuncusu lige satılır.",
  youth_filler: "Dolgu genç 21 yaşını geçmeden lige satılamaz.",
};

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError) return ERRORS[err.code] ?? "Yapılamadı. Tekrar dene.";
  return "Yapılamadı. Tekrar dene.";
}

/** Sözleşmenin son sezonu mu (yenilenmezse sezon sonunda serbest kalır)? */
export const isExpiring = (w: Pick<PlayerWage, "contractSeasonsLeft">) =>
  w.contractSeasonsLeft <= 1;

/**
 * Kendi oyuncunun sözleşmesi ve satışı (GAME_DESIGN › Oyuncu satma ve bırakma, sözleşme
 * yenileme): yenile, transfer havuzuna koy / geri al, lige direkt sat, serbest bırak. Her işlem iki
 * adımlı: önce seç, ne olacağını oku, sonra onayla.
 */
export function ContractPanel(props: { clubId: string; playerId: string }) {
  if (!isFeatureReady("contracts")) return null;
  return <ContractPanelInner {...props} />;
}

/** Bayraktan bağımsız panel (testler bunu doğrudan çizer). */
export function ContractPanelInner({ clubId, playerId }: { clubId: string; playerId: string }) {
  const finance = useClubFinance(clubId);
  const auction = useAuction();
  const ops = usePlayerContract(clubId, playerId);
  const [picked, setPicked] = useState<Action | null>(null);

  const wage = finance.data?.wages.find((w) => w.playerId === playerId);
  if (!wage) {
    // Satılan ya da bırakılan oyuncu kulüpten çıktı: sonucu yine göster.
    const gone = ops.sell.data
      ? `Oyuncu lige satıldı; bütçene ${formatMoney(ops.sell.data.price)} girdi.`
      : ops.release.data
        ? "Oyuncu serbest bırakıldı."
        : null;
    if (!gone) return null;
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sözleşme ve satış</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="status" className="text-sm text-success">
            {gone}
          </p>
        </CardContent>
      </Card>
    );
  }

  const status = auction.data?.auction?.status ?? null;
  const windowOpen = status === "open";
  const canList = status === "open" || status === "scheduled";
  const actions: { key: Action; label: string; show: boolean; danger?: boolean }[] = [
    { key: "renew", label: "Sözleşmeyi yenile", show: !!wage.renewal },
    { key: "list", label: "Transfer havuzuna koy", show: !wage.listed && canList },
    { key: "sell", label: "Lige sat", show: wage.quickSalePrice !== undefined },
    { key: "unlist", label: "Havuzdan geri al", show: !!wage.listed && !windowOpen },
    {
      key: "release",
      label: "Serbest bırak",
      show: !wage.listed && wage.releaseCost !== undefined,
      danger: true,
    },
  ];
  const visible = actions.filter((a) => a.show);
  const pending = Object.values(ops).some((m) => m.isPending);
  const error = Object.values(ops).find((m) => m.error)?.error;
  const done = Object.entries(ops).find(([, m]) => m.isSuccess)?.[0] as Action | undefined;

  function confirm() {
    if (!picked) return;
    for (const m of Object.values(ops)) m.reset();
    ops[picked].mutate(undefined, { onSuccess: () => setPicked(null) });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sözleşme ve satış</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums">{formatMoney(wage.salary)}/sezon</span>
          <span className="text-muted">· {wage.contractSeasonsLeft} sezon kaldı</span>
          {isExpiring(wage) && <Badge variant="danger">Sözleşme bitiyor</Badge>}
          {wage.listed && <Badge variant="outline">Transfer havuzunda</Badge>}
          {wage.youthFiller && <Badge variant="warning">Dolgu genç</Badge>}
        </div>
        {wage.youthFiller && (
          <p className="text-muted">
            Dolgu genç 21 yaşını geçmeden lige satılamaz; serbest bırakırsan havuza düşmez, ligden
            ayrılır. Takas, doğrudan satış ve kiralama serbesttir.
          </p>
        )}
        {isExpiring(wage) && !wage.listed && (
          <p className="text-muted">Yenilemezsen sezon sonunda serbest kalır; para almazsın.</p>
        )}
        {wage.listed && (
          <p className="text-muted">
            Transfer döneminde açık artırmada. Satılırsa parası bütçene girer; satılmazsa kulübünde
            kalır.
          </p>
        )}
        {wage.quickSalePrice !== undefined && (
          <p className="text-muted">
            Lige hemen satarsan{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatMoney(wage.quickSalePrice)}
            </span>{" "}
            alırsın
            {!canList && "; havuza koymak için transfer dönemi takvimde olmalı"}.
          </p>
        )}

        {visible.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {visible.map((a) => (
              <Button
                key={a.key}
                variant={picked === a.key ? "default" : "outline"}
                aria-pressed={picked === a.key}
                className={cn(
                  "min-h-11 whitespace-normal px-2 text-center",
                  a.danger && picked !== a.key && "text-danger",
                )}
                onClick={() => setPicked(picked === a.key ? null : a.key)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        )}

        {picked && (
          <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <p>{explain(picked, wage)}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => setPicked(null)}>
                Vazgeç
              </Button>
              <Button
                disabled={pending}
                className={cn("min-h-11", picked === "release" && "bg-danger hover:bg-danger/90")}
                onClick={confirm}
              >
                Onayla
              </Button>
            </div>
          </div>
        )}

        {error ? (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        ) : (
          done &&
          !picked && (
            <p role="status" className="text-success">
              {DONE[done]}
            </p>
          )
        )}
      </CardContent>
    </Card>
  );
}

const DONE: Record<Action, string> = {
  renew: "Sözleşme yenilendi.",
  list: "Oyuncu transfer havuzunda.",
  unlist: "Oyuncu havuzdan geri alındı.",
  sell: "Oyuncu lige satıldı.",
  release: "Oyuncu serbest bırakıldı.",
};

function explain(action: Action, w: PlayerWage): string {
  switch (action) {
    case "renew":
      return w.renewal
        ? `Yeni maaş ${formatMoney(w.renewal.salary)}/sezon, hemen geçerli. Sözleşme ${w.renewal.seasons} sezon uzar.`
        : "";
    case "list":
      return "Oyuncu açık artırmaya çıkar; en yüksek teklifi veren alır, parası bütçene girer. Dönem açıldıktan sonra geri alamazsın.";
    case "unlist":
      return "Oyuncu havuzdan çıkar ve kulübünde kalır.";
    case "sell":
      return `Oyuncu hemen lige satılır, ${formatMoney(w.quickSalePrice ?? 0)} bütçene girer. Oyuncu sıradaki transfer döneminde havuza çıkar; açık takas teklifleri düşer. Geri alınamaz.`;
    case "release":
      return `Tazminat ${formatMoney(w.releaseCost ?? 0)} (kalan sözleşmenin yarısı) bütçenden düşer, ${
        w.youthFiller
          ? "oyuncu ligden ayrılır (dolgu genç havuza düşmez)"
          : "oyuncu kulüpten ayrılır"
      }. Geri alınamaz.`;
  }
}

/** Sözleşmesi bu sezon biten (ve havuzda olmayan) oyuncular. */
export const expiringWages = (wages: PlayerWage[]) =>
  wages.filter((w) => isExpiring(w) && !w.listed);

/** Kulüp sayfasında kırmızı uyarı: sözleşmesi biten oyuncular, oyuncu sayfasına bağlı. */
export function ExpiringContractsWarning({ clubId }: { clubId: string }) {
  const finance = useClubFinance(clubId);
  const expiring = expiringWages(finance.data?.wages ?? []);
  if (!expiring.length) return null;
  return (
    <div
      role="status"
      className="mb-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
    >
      <p className="font-semibold text-danger">
        {expiring.length} oyuncunun sözleşmesi bu sezon bitiyor
      </p>
      <p className="text-muted">Yenilemezsen sezon sonunda serbest kalırlar.</p>
      <ul className="mt-1 flex flex-wrap gap-x-3">
        {expiring.map((w) => (
          <li key={w.playerId}>
            <Link
              to={`/players/${w.playerId}`}
              className="inline-flex min-h-11 items-center underline underline-offset-2"
            >
              {w.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
