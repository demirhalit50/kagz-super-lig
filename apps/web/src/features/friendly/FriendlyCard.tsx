import { FRIENDLY_STATUS_LABELS, type Friendly } from "@kagz/shared";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useFriendlyAction } from "@/hooks/queries";
import { formatKickoff, formatRemaining } from "@/lib/format";
import { friendlyErrorText } from "./friendly-utils";

/**
 * Bir dostluk maçı: ev sahibi (teklif eden) – deplasman, saat, durum. Kulübün kendi bekleyen
 * teklifinde cevap düğmeleri (gelen: kabul / ret, giden: geri çek); maç canlıysa ya da oynandıysa
 * maç ekranına bağlantı.
 */
export function FriendlyCard({
  friendly,
  nameOf,
  clubId,
  now,
}: {
  friendly: Friendly;
  nameOf: (clubId: string) => string;
  /** Bakan kulüp (cevap düğmeleri için); herkese açık listede yok. */
  clubId?: string;
  now: number;
}) {
  const action = useFriendlyAction(clubId ?? "");
  const pending = friendly.status === "pending";
  const incoming = !!clubId && friendly.receiverClubId === clubId;
  const outgoing = !!clubId && friendly.proposerClubId === clubId;
  const fixture = friendly.fixture;
  const live = fixture?.status === "live" || fixture?.status === "locked";
  const run = (a: "accept" | "reject" | "withdraw") =>
    action.mutate({ friendlyId: friendly.id, action: a });

  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-2 pt-4">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 text-sm">
              <span className="font-semibold">{nameOf(friendly.proposerClubId)}</span>
              {fixture?.score ? (
                <span className="mx-1.5 font-bold tabular-nums">
                  {fixture.score.home} – {fixture.score.away}
                </span>
              ) : (
                <span className="mx-1.5 text-muted">–</span>
              )}
              <span className="font-semibold">{nameOf(friendly.receiverClubId)}</span>
            </p>
            {live ? (
              <Badge variant="danger">Canlı</Badge>
            ) : (
              <Badge variant={pending ? "warning" : "default"}>
                {fixture?.status === "played" ? "Oynandı" : FRIENDLY_STATUS_LABELS[friendly.status]}
              </Badge>
            )}
          </div>
          {friendly.wager && <WagerLine friendly={friendly} nameOf={nameOf} />}
          <p className="text-xs text-muted">
            {formatKickoff(friendly.scheduledAt)}
            {pending && (
              <>
                {" "}
                · cevap için{" "}
                <span className="tabular-nums">
                  {formatRemaining(Date.parse(friendly.expiresAt) - now)}
                </span>{" "}
                kaldı
              </>
            )}
          </p>

          {action.error && (
            <p role="alert" className="text-sm text-danger">
              {friendlyErrorText(action.error)}
            </p>
          )}

          {pending && incoming && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={action.isPending} onClick={() => run("reject")}>
                Reddet
              </Button>
              <Button disabled={action.isPending} onClick={() => run("accept")}>
                Kabul et
              </Button>
            </div>
          )}
          {pending && outgoing && (
            <Button variant="outline" disabled={action.isPending} onClick={() => run("withdraw")}>
              Geri çek
            </Button>
          )}
          {fixture && (live || fixture.status === "played") && (
            <Link
              to={`/matches/${fixture.id}`}
              className={buttonVariants({ variant: live ? "default" : "outline" })}
            >
              {live ? "İzle" : "Maçı aç"}
            </Link>
          )}
        </CardContent>
      </Card>
    </li>
  );
}

/** Bahisli maçın jeton satırı (GAME_DESIGN › Bahisli dostluk maçı). */
function WagerLine({
  friendly,
  nameOf,
}: {
  friendly: Friendly;
  nameOf: (clubId: string) => string;
}) {
  const wager = friendly.wager!;
  const amount = wager.amount.toLocaleString("tr-TR");
  const pot = (wager.amount * 2).toLocaleString("tr-TR");
  let text = `Bahisli: iki taraf ${amount}'er jeton koyar, kazanan ${pot} jetonu alır.`;
  if (wager.status === "won" && wager.winnerClubId) {
    text = `Bahisli: ${nameOf(wager.winnerClubId)} ${pot} jetonu aldı.`;
  } else if (wager.status === "refunded") {
    text = `Bahisli (${amount} jeton): jetonlar sahiplerine geri döndü.`;
  }
  return (
    <p className="flex items-center gap-2 text-sm">
      <Badge variant="warning">Bahisli</Badge>
      <span>{text}</span>
    </p>
  );
}
