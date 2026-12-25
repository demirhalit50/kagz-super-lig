import { ApiRequestError, type PlayerWage } from "@kagz/shared";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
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
  youth_weekly: "Haftalık öneriden gelen genç 21 yaşını geçmeden lige satılamaz.",
};

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError) return ERRORS[err.code] ?? "Yapılamadı. Tekrar dene.";
  return "Yapılamadı. Tekrar dene.";
}

/** Sözleşmenin son sezonu mu (yenilenmezse sezon sonunda serbest kalır)? */
export const isExpiring = (w: Pick<PlayerWage, "contractSeasonsLeft">) =>
  w.contractSeasonsLeft <= 1;

/** Oyuncu sayfasında sözleşme kartının çapası (üstteki özet satırı buraya kaydırır). */
const CONTRACT_ANCHOR = "sozlesme";

/**
 * Oyuncu sayfasının başındaki tek satırlık sözleşme özeti: maaş, kalan sezon, biten sözleşme
 * uyarısı. Dokununca sayfanın altındaki "Sözleşme ve satış" kartına kayar (işlemler orada).
 */
export function ContractSummary(props: { clubId: string; playerId: string }) {
  if (!isFeatureReady("contracts")) return null;
  return <ContractSummaryInner {...props} />;
}

function ContractSummaryInner({ clubId, playerId }: { clubId: string; playerId: string }) {
  const wage = useClubFinance(clubId).data?.wages.find((w) => w.playerId === playerId);
  if (!wage) return null;
  return (
    <a
      href={`#${CONTRACT_ANCHOR}`}
      onClick={(e) => {
        const card = document.getElementById(CONTRACT_ANCHOR);
        if (!card?.scrollIntoView) return;
        e.preventDefault();
        const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        card.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      }}
      className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm hover:bg-surface-2"
    >
      <span className="text-muted">Sözleşme</span>
      <span className="font-semibold tabular-nums">{formatMoney(wage.salary)}/sezon</span>
      <span className="text-muted">· {wage.contractSeasonsLeft} sezon</span>
      {isExpiring(wage) && <Badge variant="danger">Bitiyor</Badge>}
      {wage.listed && <Badge variant="outline">Havuzda</Badge>}
      <ChevronDown className="ml-auto size-4 shrink-0 text-muted" aria-hidden />
    </a>
  );
}

/**
 * Kendi oyuncunun sözleşmesi ve satışı (GAME_DESIGN › Oyuncu satma ve bırakma, sözleşme
 * yenileme): yenile, transfer havuzuna koy / geri al, lige direkt sat, serbest bırak. Her işlem iki
 * adımlı: önce seç, ne olacağını oku, sonra onayla.
 */
/** Lige satış sonucu: eksideki kulübe paranın eksiyi kapattığı da söylenir. */
export function soldMessage(price: number, budget: number): string {
  const sold = `Oyuncu lige satıldı; bütçene ${formatMoney(price)} girdi.`;
  return budget < 0
    ? `${sold} Bütçen eksideydi, para önce eksiyi kapattı: şimdi ${formatMoney(budget)}.`
    : `${sold} Bütçen şimdi ${formatMoney(budget)}.`;
}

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
      ? soldMessage(ops.sell.data.price, ops.sell.data.summary.budget)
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
  const safe = visible.filter((a) => !a.danger);
  const danger = visible.filter((a) => a.danger);
  const pending = Object.values(ops).some((m) => m.isPending);
  const error = Object.values(ops).find((m) => m.error)?.error;
  const done = Object.entries(ops).find(([, m]) => m.isSuccess)?.[0] as Action | undefined;

  function confirm() {
    if (!picked) return;
    for (const m of Object.values(ops)) m.reset();
    ops[picked].mutate(undefined, { onSuccess: () => setPicked(null) });
  }

  return (
    <Card id={CONTRACT_ANCHOR} className="scroll-mt-20">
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
        {wage.youthWeekly && (
          <p className="text-muted">
            Avcının haftalık önerisinden gelen genç 21 yaşını geçmeden lige satılamaz; serbest
            bırakırsan havuza düşmez, ligden ayrılır. Takas, doğrudan satış ve kiralama serbesttir.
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

        {safe.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {safe.map((a) => (
              <Button
                key={a.key}
                variant={picked === a.key ? "default" : "outline"}
                aria-pressed={picked === a.key}
                className={cn(
                  "min-h-11 px-2 text-center whitespace-normal",
                  safe.length % 2 === 1 && "last:col-span-2",
                )}
                onClick={() => setPicked(picked === a.key ? null : a.key)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        )}
        {/* Geri alınmayan işlem öbürlerinden ayrı durur (yanlışlıkla basılmasın). */}
        {danger.map((a) => (
          <div
            key={a.key}
            className="flex items-center justify-between gap-3 border-t border-border pt-3"
          >
            <p className="min-w-0 text-xs text-muted">Oyuncuyu kadrodan çıkarır; geri alınmaz.</p>
            <Button
              variant={picked === a.key ? "default" : "ghost"}
              size="sm"
              aria-pressed={picked === a.key}
              className={cn(
                "shrink-0",
                picked === a.key ? "bg-danger hover:bg-danger/90" : "text-danger",
              )}
              onClick={() => setPicked(picked === a.key ? null : a.key)}
            >
              {a.label}
            </Button>
          </div>
        ))}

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
        w.youthFiller || w.youthWeekly
          ? `oyuncu ligden ayrılır (${w.youthFiller ? "dolgu" : "haftalık öneriden gelen"} genç havuza düşmez)`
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
    <details className="group mb-3 rounded-xl border border-warning/50 bg-warning/10">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm [&::-webkit-details-marker]:hidden">
        <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {expiring.length} oyuncunun sözleşmesi bitiyor
        </span>
        <ChevronDown
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <ul className="flex flex-col px-3 pb-2">
        {expiring.map((w) => (
          <li key={w.playerId}>
            <Link
              to={`/players/${w.playerId}`}
              aria-label={w.name}
              className="flex min-h-11 items-center justify-between gap-2 border-t border-warning/20 text-sm"
            >
              <span className="truncate">{w.name}</span>
              <span aria-hidden className="font-semibold text-warning">
                Yenile
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
