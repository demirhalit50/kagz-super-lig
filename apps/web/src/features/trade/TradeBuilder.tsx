import {
  POSITIONS,
  POSITION_LABELS,
  TRADE_KIND_LABELS,
  TRADE_KINDS,
  TRADE_MAX_PLAYERS_PER_SIDE,
  tradeSideValue,
  tradeValueGapOk,
  type Club,
  type TradeBoard,
  type TradeBoardPlayer,
  type TradeKind,
  type TradeSide,
} from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fullName } from "@/features/squad/player-utils";
import { useProposeTrade, useTradeBoard } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { tradeErrorText } from "./trade-utils";
import { PlayingTimeTag } from "@/features/squad/PlayingTime";
import { abilityTone } from "@/lib/rating";

const positionOrder = (p: TradeBoardPlayer) => POSITIONS.indexOf(p.player.position);
/** Süre isteyenler önde (GAME_DESIGN › Süre isteyen oyuncu), sonra mevki ve MY. */
const wants = (p: TradeBoardPlayer) => (p.player.wantsPlayingTime ? 0 : 1);
const sortPlayers = (list: TradeBoardPlayer[]) =>
  [...list].sort(
    (a, b) =>
      wants(a) - wants(b) ||
      positionOrder(a) - positionOrder(b) ||
      b.player.currentAbility - a.player.currentAbility,
  );

/**
 * Yeni teklif (GAME_DESIGN › Takas ve doğrudan satış): karşı kulübü seç, iki A takımdan oyuncu
 * işaretle, istersen para ekle. Değer çubuğu adalet sınırını gösterir; kadro, maaş ve bütçe
 * sunucuda denetlenir. `initialPartnerId` / `initialRequestedId` oyuncu sayfasından gelir.
 */
export function TradeBuilder({
  clubId,
  partners,
  windowOpen,
  initialPartnerId,
  initialRequestedId,
}: {
  clubId: string;
  partners: Club[];
  windowOpen: boolean;
  initialPartnerId?: string;
  initialRequestedId?: string;
}) {
  const startPartner = partners.some((c) => c.id === initialPartnerId)
    ? initialPartnerId!
    : (partners[0]?.id ?? "");
  const [partnerId, setPartnerId] = useState(startPartner);
  const [kind, setKind] = useState<TradeKind>("trade");
  const board = useTradeBoard(clubId, partnerId || undefined);

  if (partners.length === 0) {
    return (
      <p className="text-sm text-muted">
        Takas yapabileceğin menajerli başka kulüp yok. Bot kulüplerle takas yapılmaz.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Karşı kulüp</span>
        <select
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          className="min-h-11 rounded-md border border-border bg-background px-3 text-base"
        >
          {partners.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.ownerName ? ` (${c.ownerName})` : ""}
            </option>
          ))}
        </select>
      </label>
      <div role="group" aria-label="Teklif türü" className="grid grid-cols-2 gap-2">
        {TRADE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "min-h-11 rounded-md border px-3 text-sm font-medium",
              kind === k ? "border-home bg-home/15 text-foreground" : "border-border text-muted",
            )}
          >
            {TRADE_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      {board.isLoading && <p className="text-sm text-muted">Kadrolar yükleniyor…</p>}
      {board.error && (
        <p role="alert" className="text-sm text-danger">
          {tradeErrorText(board.error)}
        </p>
      )}
      {board.data && kind === "loan" && (
        <LoanForm
          key={`loan-${partnerId}`}
          board={board.data}
          clubId={clubId}
          partnerName={partners.find((c) => c.id === partnerId)?.name ?? "Karşı kulüp"}
          windowOpen={windowOpen}
        />
      )}
      {board.data && kind === "trade" && (
        <BuilderForm
          // Kulüp değişince seçimler sıfırlanır.
          key={partnerId}
          board={board.data}
          clubId={clubId}
          partnerName={partners.find((c) => c.id === partnerId)?.name ?? "Karşı kulüp"}
          windowOpen={windowOpen}
          initialRequestedId={partnerId === initialPartnerId ? initialRequestedId : undefined}
        />
      )}
    </div>
  );
}

function BuilderForm({
  board,
  clubId,
  partnerName,
  windowOpen,
  initialRequestedId,
}: {
  board: TradeBoard;
  clubId: string;
  partnerName: string;
  windowOpen: boolean;
  initialRequestedId?: string;
}) {
  const propose = useProposeTrade(clubId);
  const [offered, setOffered] = useState<ReadonlySet<string>>(new Set());
  const [requested, setRequested] = useState<ReadonlySet<string>>(() => {
    const p = board.partner.players.find((x) => x.player.id === initialRequestedId);
    return new Set(p && !p.listed ? [p.player.id] : []);
  });
  const [amountText, setAmountText] = useState("");
  const [payer, setPayer] = useState<TradeSide>("proposer");
  const [sent, setSent] = useState(false);

  const { own, partner, rules } = board;
  const amount = Math.max(0, Math.floor(Number(amountText) || 0));
  const money = amount > 0 ? { amount, payer } : null;
  const prices = (list: TradeBoardPlayer[], ids: ReadonlySet<string>) =>
    list.filter((p) => ids.has(p.player.id)).map((p) => p.basePrice);
  const giveValue = tradeSideValue("proposer", prices(own.players, offered), money);
  const getValue = tradeSideValue("receiver", prices(partner.players, requested), money);
  const fair = tradeValueGapOk(giveValue, getValue, rules.maxValueGap);
  const minRatio = Math.round((1 - rules.maxValueGap) * 100);
  const squadAfter = own.squadCount - offered.size + requested.size;
  const ownPays = money?.payer === "proposer" ? money.amount : 0;
  const tooMany =
    offered.size > TRADE_MAX_PLAYERS_PER_SIDE || requested.size > TRADE_MAX_PLAYERS_PER_SIDE;
  const limitReached = own.openCount >= rules.maxOpen;
  const canSend =
    windowOpen &&
    offered.size + requested.size > 0 &&
    fair &&
    !tooMany &&
    !limitReached &&
    ownPays <= own.available &&
    !propose.isPending;

  const toggle =
    (set: ReadonlySet<string>, update: (s: ReadonlySet<string>) => void) => (id: string) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      update(next);
      setSent(false);
      propose.reset();
    };

  const send = () =>
    propose.mutate(
      {
        receiverClubId: partner.clubId,
        offeredPlayerIds: [...offered],
        requestedPlayerIds: [...requested],
        money,
      },
      {
        onSuccess: () => {
          setOffered(new Set());
          setRequested(new Set());
          setAmountText("");
          setSent(true);
        },
      },
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <PlayerPicker
          title="Vereceklerin"
          hint={`Kadron ${own.squadCount} kişi · kullanılabilir bütçe ${formatMoney(own.available)}`}
          players={own.players}
          selected={offered}
          onToggle={toggle(offered, setOffered)}
          showSalary
        />
        <PlayerPicker
          title={`İstediklerin (${partnerName})`}
          hint={`Kadrosu ${partner.squadCount} kişi · maaşlar teklifte görünür`}
          players={partner.players}
          selected={requested}
          onToggle={toggle(requested, setRequested)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Para (isteğe bağlı)</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Tutar (€)</span>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              step={100_000}
              placeholder="0"
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value);
                setSent(false);
              }}
            />
          </label>
          <div role="group" aria-label="Parayı kim öder" className="grid grid-cols-2 gap-2">
            {(
              [
                ["proposer", "Ben öderim"],
                ["receiver", `${partnerName} öder`],
              ] as const
            ).map(([side, label]) => (
              <button
                key={side}
                type="button"
                aria-pressed={payer === side}
                onClick={() => setPayer(side)}
                className={cn(
                  "min-h-11 truncate rounded-md border px-3 text-sm",
                  payer === side
                    ? "border-home bg-home/15 text-foreground"
                    : "border-border text-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            Para kesintisiz karşı tarafa geçer. Yalnızca para verip oyuncu istemek doğrudan
            satıştır.
          </p>
        </CardContent>
      </Card>

      <section
        aria-label="Değer karşılaştırması"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <div className="grid grid-cols-2 gap-3 text-center">
          <div>
            <p className="text-xs text-muted">Verdiğin değer</p>
            <p className="font-display text-lg font-bold tabular-nums">{formatMoney(giveValue)}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Aldığın değer</p>
            <p className="font-display text-lg font-bold tabular-nums">{formatMoney(getValue)}</p>
          </div>
        </div>
        <ValueBar give={giveValue} get={getValue} fair={fair} />
        <p className={cn("text-sm", fair ? "text-success" : "text-muted")}>
          {offered.size + requested.size === 0
            ? "En az bir oyuncu seç."
            : fair
              ? "Değerler dengeli; teklif gönderilebilir."
              : `Küçük taraf büyüğün en az %${minRatio}'i olmalı.`}
        </p>
        <p className="text-xs text-muted tabular-nums">
          Takastan sonra kadron {squadAfter} kişi (sınır {rules.squadMin}–{rules.squadMax}) · açık
          teklif {own.openCount}/{rules.maxOpen}
        </p>
        {ownPays > own.available && (
          <p className="text-sm text-danger">Kullanılabilir bütçen bu parayı karşılamıyor.</p>
        )}
        {tooMany && (
          <p className="text-sm text-danger">
            Bir tarafta en çok {TRADE_MAX_PLAYERS_PER_SIDE} oyuncu olabilir.
          </p>
        )}
        {limitReached && (
          <p className="text-sm text-danger">
            Açık teklif sınırı dolu; birini geri çekince yeni teklif gönderebilirsin.
          </p>
        )}
      </section>

      {propose.error && (
        <p role="alert" className="text-sm text-danger">
          {tradeErrorText(propose.error)}
        </p>
      )}
      {sent && (
        <p role="status" className="text-sm text-success">
          Teklif gönderildi. {rules.ttlHours} saat içinde cevaplanmazsa düşer.
        </p>
      )}
      <Button disabled={!canSend} onClick={send}>
        {propose.isPending ? "Gönderiliyor…" : "Teklifi gönder"}
      </Button>
      {!windowOpen && (
        <p className="text-sm text-muted">Takas yalnızca transfer dönemi açıkken gönderilir.</p>
      )}
    </div>
  );
}

/**
 * Kiralama teklifi (GAME_DESIGN › Kiralık oyuncu): oyuncular tek yönde gider (kirala ya da kiraya
 * ver), 23 yaş ve altı A takım ya da PAF oyuncusu, sezon sonuna kadar. İsteğe bağlı bedeli ve
 * maaşı kiralayan öder. Adalet sınırı yok.
 */
function LoanForm({
  board,
  clubId,
  partnerName,
  windowOpen,
}: {
  board: TradeBoard;
  clubId: string;
  partnerName: string;
  windowOpen: boolean;
}) {
  const propose = useProposeTrade(clubId);
  const [borrow, setBorrow] = useState(true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [amountText, setAmountText] = useState("");
  const [sent, setSent] = useState(false);

  const { own, partner, rules } = board;
  const loan = rules.loan ?? { maxAge: 23, maxIn: 2, maxOut: 2 };
  const source = borrow ? partner : own;
  const candidates = [...source.players, ...(source.youthPlayers ?? [])].filter((p) => p.loanable);
  const amount = Math.max(0, Math.floor(Number(amountText) || 0));
  // Bedeli kiralayan öder: kiralıyorsan sen (proposer), kiraya veriyorsan karşı taraf.
  const money =
    amount > 0 ? { amount, payer: (borrow ? "proposer" : "receiver") as TradeSide } : null;
  const ownPays = borrow ? amount : 0;
  const myCount = borrow ? (own.loanedIn ?? 0) : (own.loanedOut ?? 0);
  const myMax = borrow ? loan.maxIn : loan.maxOut;
  const overLimit = myCount + picked.size > myMax;
  const limitReached = own.openCount >= rules.maxOpen;
  const canSend =
    windowOpen &&
    picked.size > 0 &&
    !overLimit &&
    !limitReached &&
    ownPays <= own.available &&
    !propose.isPending;

  const reset = () => {
    setSent(false);
    propose.reset();
  };
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    reset();
  };

  const send = () =>
    propose.mutate(
      {
        receiverClubId: partner.clubId,
        kind: "loan",
        offeredPlayerIds: borrow ? [] : [...picked],
        requestedPlayerIds: borrow ? [...picked] : [],
        money,
      },
      {
        onSuccess: () => {
          setPicked(new Set());
          setAmountText("");
          setSent(true);
        },
      },
    );

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Kiralama yönü" className="grid grid-cols-2 gap-2">
        {(
          [
            [true, "Kirala"],
            [false, "Kiraya ver"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={borrow === value}
            onClick={() => {
              setBorrow(value);
              setPicked(new Set());
              reset();
            }}
            className={cn(
              "min-h-11 rounded-md border px-3 text-sm",
              borrow === value
                ? "border-home bg-home/15 text-foreground"
                : "border-border text-muted",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">
        {loan.maxAge} yaş ve altı, sözleşmesi bu sezon bitmeyen oyuncular. Oyuncu sezon sonuna kadar{" "}
        {borrow ? "senin" : `${partnerName} kulübünün`} A takımında oynar, sonra döner; maaşını
        kiralayan öder ve kendi kulübüne karşı oynayamaz.
      </p>
      {candidates.length === 0 ? (
        <p className="text-sm text-muted">Kiralanabilecek oyuncu yok.</p>
      ) : (
        <PlayerPicker
          title={borrow ? `Kiralamak istediklerin (${partnerName})` : "Kiraya vereceklerin"}
          hint={`Kiraladığın ${own.loanedIn ?? 0}/${loan.maxIn} · kiraya verdiğin ${own.loanedOut ?? 0}/${loan.maxOut}`}
          players={candidates}
          selected={picked}
          onToggle={toggle}
          showSalary={!borrow}
        />
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">
          Kiralama bedeli (isteğe bağlı, {borrow ? "sen ödersin" : `${partnerName} öder`})
        </span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          step={100_000}
          placeholder="0"
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
            reset();
          }}
        />
      </label>
      {overLimit && (
        <p className="text-sm text-danger">
          Aynı anda en çok {myMax} oyuncu {borrow ? "kiralayabilirsin" : "kiraya verebilirsin"}.
        </p>
      )}
      {ownPays > own.available && (
        <p className="text-sm text-danger">Kullanılabilir bütçen bu bedeli karşılamıyor.</p>
      )}
      {limitReached && (
        <p className="text-sm text-danger">
          Açık teklif sınırı dolu; birini geri çekince yeni teklif gönderebilirsin.
        </p>
      )}
      {propose.error && (
        <p role="alert" className="text-sm text-danger">
          {tradeErrorText(propose.error)}
        </p>
      )}
      {sent && (
        <p role="status" className="text-sm text-success">
          Teklif gönderildi. {rules.ttlHours} saat içinde cevaplanmazsa düşer.
        </p>
      )}
      <Button disabled={!canSend} onClick={send}>
        {propose.isPending ? "Gönderiliyor…" : "Kiralama teklifini gönder"}
      </Button>
      {!windowOpen && (
        <p className="text-sm text-muted">Kiralama yalnızca transfer dönemi açıkken gönderilir.</p>
      )}
    </div>
  );
}

/** İki değerin oranı: dengeliyse yeşil, değilse uyarı rengi. */
function ValueBar({ give, get, fair }: { give: number; get: number; fair: boolean }) {
  const total = give + get;
  const share = total > 0 ? (give / total) * 100 : 50;
  return (
    <div
      role="img"
      aria-label={`Verdiğin %${Math.round(share)}, aldığın %${Math.round(100 - share)}`}
      className="flex h-2 overflow-hidden rounded-full bg-surface-2"
    >
      <div
        className={cn("h-full", fair ? "bg-success" : "bg-warning")}
        style={{ width: `${share}%` }}
      />
    </div>
  );
}

function PlayerPicker({
  title,
  hint,
  players,
  selected,
  onToggle,
  showSalary = false,
}: {
  title: string;
  hint: string;
  players: TradeBoardPlayer[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  showSalary?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {title}
          {selected.size > 0 && (
            <span className="ml-2 text-sm font-normal text-muted tabular-nums">
              {selected.size} seçili
            </span>
          )}
        </CardTitle>
        <p className="text-xs text-muted">{hint}</p>
      </CardHeader>
      <CardContent>
        <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto" aria-label={title}>
          {sortPlayers(players).map((p) => {
            const on = selected.has(p.player.id);
            return (
              <li key={p.player.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={p.listed}
                  onClick={() => onToggle(p.player.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-md border px-3 py-1 text-left text-sm disabled:opacity-50",
                    on ? "border-home bg-home/15" : "border-border",
                  )}
                >
                  <span className="w-9 shrink-0 text-xs text-muted">
                    {POSITION_LABELS[p.player.position]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{fullName(p.player)}</span>
                    <PlayingTimeTag player={p.player} />
                    <span className="block text-xs text-muted tabular-nums">
                      MY{" "}
                      <span className={cn("font-semibold", abilityTone(p.player.currentAbility))}>
                        {p.player.currentAbility}
                      </span>{" "}
                      · {p.player.age} yaş
                      {showSalary && p.salary !== null && <> · {formatMoney(p.salary)}/sezon</>}
                      {p.listed && <> · Havuzda</>}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold tabular-nums">
                    {formatMoney(p.basePrice)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
