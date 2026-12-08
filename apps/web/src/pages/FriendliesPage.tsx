import type { Club, Friendly, FriendlyRules } from "@kagz/shared";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { FriendlyCard } from "@/features/friendly/FriendlyCard";
import {
  defaultKickoff,
  friendlyErrorText,
  toLocalInput,
} from "@/features/friendly/friendly-utils";
import {
  useClubFriendlies,
  useClubs,
  useFriendlies,
  useMe,
  useProposeFriendly,
} from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/** Geçmişte gösterilen en çok teklif. */
const HISTORY_LIMIT = 10;

/**
 * Dostluk maçları (GAME_DESIGN › Lig ve sezon yapısı › Dostluk maçı). Herkes yaklaşan, canlı ve son
 * oynanan dostluk maçlarını görür ve izler; kulübü olan menajer teklif gönderir, gelen teklife
 * cevap verir. Kulüp sayfasından `?club=<kulüp>` ile gelinirse o kulüp seçili açılır.
 */
export function FriendliesPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const clubs = useClubs();
  const pub = useFriendlies();
  const mine = useClubFriendlies(clubId);
  const [params] = useSearchParams();
  const clubById = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const nameOf = (id: string) => clubById.get(id)?.name ?? "Kulüp";
  const now = Date.now();

  const loading = me.isLoading || clubs.isLoading || pub.isLoading || (!!clubId && mine.isLoading);
  const error = pub.error ?? mine.error;

  const own = mine.data?.friendlies ?? [];
  const incoming = own.filter((f) => f.status === "pending" && f.receiverClubId === clubId);
  const outgoing = own.filter((f) => f.status === "pending" && f.proposerClubId === clubId);
  const history = own
    .filter((f) => f.status !== "pending" && f.status !== "accepted")
    .slice(0, HISTORY_LIMIT);
  const partners = (clubs.data ?? []).filter((c) => c.id !== clubId && !c.isBot && c.ownerName);
  const list = (items: Friendly[], label: string, withActions: boolean) => (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {items.map((f) => (
        <FriendlyCard
          key={f.id}
          friendly={f}
          nameOf={nameOf}
          now={now}
          {...(withActions && clubId ? { clubId } : {})}
        />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Dostluk maçları</PageTitle>
      <p className="-mt-2 text-sm text-muted">
        Menajerler istedikleri zaman birbirine maç teklif eder. Maç kayıtlı taktikle oynanır ve
        herkes canlı izler; sakatlık, kart cezası, yorgunluk, para ve puan yok. İstersen ortaya
        jeton koyarsın: kazanan iki tarafın jetonunu alır.
      </p>

      {loading ? (
        <LoadingList rows={3} />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        <>
          {clubId && (
            <>
              <section className="flex flex-col gap-2">
                <h2 className="font-display text-lg font-bold">Gelen teklifler</h2>
                {incoming.length ? (
                  list(incoming, "Gelen teklifler", true)
                ) : (
                  <p className="text-sm text-muted">Bekleyen gelen teklif yok.</p>
                )}
              </section>
              {outgoing.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h2 className="font-display text-lg font-bold">Giden teklifler</h2>
                  {list(outgoing, "Giden teklifler", true)}
                </section>
              )}
              <section className="flex flex-col gap-2">
                <h2 className="font-display text-lg font-bold">Maç teklif et</h2>
                <ProposeForm
                  clubId={clubId}
                  partners={partners}
                  initialPartnerId={params.get("club") ?? undefined}
                  maxLeadDays={mine.data?.rules.maxLeadDays ?? 7}
                  wagerRules={mine.data?.rules.wager}
                />
              </section>
            </>
          )}

          <section className="flex flex-col gap-2">
            <h2 className="font-display text-lg font-bold">Maçlar</h2>
            {pub.data?.length ? (
              list(pub.data, "Dostluk maçları", false)
            ) : (
              <p className="text-sm text-muted">Yaklaşan ya da son oynanan dostluk maçı yok.</p>
            )}
          </section>

          {history.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="font-display text-lg font-bold">Geçmiş teklifler</h2>
              {list(history, "Geçmiş teklifler", false)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ProposeForm({
  clubId,
  partners,
  initialPartnerId,
  maxLeadDays,
  wagerRules,
}: {
  clubId: string;
  partners: Club[];
  initialPartnerId: string | undefined;
  maxLeadDays: number;
  wagerRules: FriendlyRules["wager"];
}) {
  const propose = useProposeFriendly(clubId);
  const [partnerId, setPartnerId] = useState(
    partners.some((c) => c.id === initialPartnerId) ? initialPartnerId! : (partners[0]?.id ?? ""),
  );
  const [at, setAt] = useState(() => toLocalInput(defaultKickoff(Date.now())));
  const [sent, setSent] = useState(false);
  // Bahis (isteğe bağlı): boşsa bahissiz teklif.
  const [wager, setWager] = useState("");
  const wagerAmount = wager.trim() === "" ? undefined : Number(wager);
  const wagerInvalid =
    wagerAmount !== undefined &&
    (!Number.isInteger(wagerAmount) ||
      (wagerRules !== undefined && (wagerAmount < wagerRules.min || wagerAmount > wagerRules.max)));

  if (partners.length === 0) {
    return (
      <p className="text-sm text-muted">
        Maç yapabileceğin menajerli başka kulüp yok. Bot kulüplerle dostluk maçı yapılmaz.
      </p>
    );
  }

  const submit = () => {
    const when = new Date(at);
    if (!partnerId || Number.isNaN(when.getTime()) || wagerInvalid) return;
    setSent(false);
    propose.mutate(
      {
        opponentClubId: partnerId,
        scheduledAt: when.toISOString(),
        ...(wagerAmount !== undefined ? { wager: wagerAmount } : {}),
      },
      { onSuccess: () => setSent(true) },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Rakip</span>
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
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Başlama saati (en geç {maxLeadDays} gün sonra)</span>
        <input
          type="datetime-local"
          value={at}
          onChange={(e) => setAt(e.target.value)}
          className="min-h-11 rounded-md border border-border bg-background px-3 text-base"
        />
      </label>
      {wagerRules && wagerRules.perWeek > 0 && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">
            Bahis (isteğe bağlı, {wagerRules.min.toLocaleString("tr-TR")}–
            {wagerRules.max.toLocaleString("tr-TR")} jeton)
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={wagerRules.min}
            max={wagerRules.max}
            step={50}
            placeholder="Bahissiz"
            value={wager}
            onChange={(e) => setWager(e.target.value)}
            aria-invalid={wagerInvalid}
            className="min-h-11 rounded-md border border-border bg-background px-3 text-base"
          />
          <span className="text-xs text-muted">
            Jeton şimdi cüzdanından düşer; rakip kabul ederken aynı tutarı koyar. Kazanan hepsini
            alır, beraberlikte ya da maç olmazsa herkes jetonunu geri alır. Haftada en çok{" "}
            {wagerRules.perWeek} bahisli maç, aynı rakiple haftada bir.
          </span>
        </label>
      )}
      {propose.error && (
        <p role="alert" className="text-sm text-danger">
          {friendlyErrorText(propose.error)}
        </p>
      )}
      {sent && !propose.error && (
        <p role="status" className="text-sm text-success">
          Teklif gönderildi. Karşı taraf kabul edince maç takvime girer.
        </p>
      )}
      <Button disabled={propose.isPending || !partnerId || !at || wagerInvalid} onClick={submit}>
        Teklif gönder
      </Button>
    </div>
  );
}
