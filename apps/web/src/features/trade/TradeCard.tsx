import { POSITION_LABELS, TRADE_STATUS_LABELS, type Trade, type TradePlayer } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fullName } from "@/features/squad/player-utils";
import { useTradeAction } from "@/hooks/queries";
import { formatMoney, formatRemaining } from "@/lib/format";
import { STATUS_VARIANT, tradeErrorText, tradePerspective } from "./trade-utils";
import { abilityTone } from "@/lib/rating";
import { cn } from "@/lib/utils";

/**
 * Bir takas teklifi: verdiklerin ve aldıkların (oyuncular sözleşmesiyle geçer), para ve değerler.
 * Gelen bekleyen teklif kabul edilir (iki adımlı) ya da reddedilir; giden bekleyen teklif geri
 * çekilir.
 */
export function TradeCard({
  trade,
  clubId,
  partnerName,
  now,
}: {
  trade: Trade;
  clubId: string;
  partnerName: string;
  now: number;
}) {
  const p = tradePerspective(trade, clubId);
  const action = useTradeAction(clubId);
  const [confirming, setConfirming] = useState(false);
  const pending = trade.status === "pending";
  const loan = trade.kind === "loan";
  const run = (a: "accept" | "reject" | "withdraw") =>
    action.mutate({ tradeId: trade.id, action: a }, { onSettled: () => setConfirming(false) });

  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-3 pt-4">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm">
              <span className="font-semibold">{partnerName}</span>
              <span className="text-muted">
                {p.outgoing ? " kulübüne gönderdin" : " kulübünden geldi"}
              </span>
            </p>
            <span className="flex shrink-0 flex-wrap justify-end gap-1">
              {loan && <Badge variant="outline">Kiralık</Badge>}
              <Badge variant={STATUS_VARIANT[trade.status]}>
                {TRADE_STATUS_LABELS[trade.status]}
              </Badge>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Side
              title={loan ? "Kiraya verdiğin" : "Verdiğin"}
              players={p.give}
              money={p.moneyOut}
              value={loan ? null : p.giveValue}
            />
            <Side
              title={loan ? "Kiraladığın" : "Aldığın"}
              players={p.get}
              money={p.moneyIn}
              value={loan ? null : p.getValue}
            />
          </div>

          {pending && (
            <p className="text-xs text-muted">
              Cevap için{" "}
              <span className="tabular-nums">
                {formatRemaining(Date.parse(trade.expiresAt) - now)}
              </span>{" "}
              kaldı; sonra teklif düşer.
            </p>
          )}

          {action.error && (
            <p role="alert" className="text-sm text-danger">
              {tradeErrorText(action.error)}
            </p>
          )}

          {pending && !p.outgoing && confirming && (
            <div className="flex flex-col gap-2 rounded-md bg-surface-2 p-3 text-sm">
              <p>
                {loan
                  ? "Kabul edince kiralama hemen başlar: oyuncu sezon sonuna kadar kiralayanın A takımında oynar, maaşını kiralayan öder"
                  : "Kabul edince takas hemen gerçekleşir: oyuncular sözleşmeleriyle geçer"}
                {p.moneyOut > 0 && <>, bütçenden {formatMoney(p.moneyOut)} çıkar</>}
                {p.moneyIn > 0 && <>, bütçene {formatMoney(p.moneyIn)} girer</>}.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => setConfirming(false)}>
                  Vazgeç
                </Button>
                <Button disabled={action.isPending} onClick={() => run("accept")}>
                  Evet, kabul et
                </Button>
              </div>
            </div>
          )}
          {pending && !p.outgoing && !confirming && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={action.isPending} onClick={() => run("reject")}>
                Reddet
              </Button>
              <Button disabled={action.isPending} onClick={() => setConfirming(true)}>
                Kabul et
              </Button>
            </div>
          )}
          {pending && p.outgoing && (
            <Button variant="outline" disabled={action.isPending} onClick={() => run("withdraw")}>
              Geri çek
            </Button>
          )}
        </CardContent>
      </Card>
    </li>
  );
}

function Side({
  title,
  players,
  money,
  value,
}: {
  title: string;
  players: TradePlayer[];
  money: number;
  /** Kiralamada değer gösterilmez (null). */
  value: number | null;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-xs font-semibold text-muted">{title}</p>
      {players.length === 0 && money === 0 && <p className="text-sm text-muted">—</p>}
      <ul className="flex flex-col gap-1">
        {players.map((tp) => (
          <li key={tp.player.id} className="min-w-0 text-sm">
            <Link
              to={`/players/${tp.player.id}`}
              className="flex min-h-11 flex-col justify-center underline-offset-2 hover:underline"
            >
              <span className="truncate">
                <span className="text-xs text-muted">{POSITION_LABELS[tp.player.position]}</span>{" "}
                {fullName(tp.player)}
              </span>
              <span className="text-xs text-muted tabular-nums">
                MY{" "}
                <span className={cn("font-semibold", abilityTone(tp.player.currentAbility))}>
                  {tp.player.currentAbility}
                </span>{" "}
                · {formatMoney(tp.salary)}/sezon · {tp.contractSeasonsLeft} sezon
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {money > 0 && <p className="text-sm font-semibold tabular-nums">+ {formatMoney(money)}</p>}
      {value !== null && (
        <p className="text-xs text-muted tabular-nums">Değer {formatMoney(value)}</p>
      )}
    </div>
  );
}
