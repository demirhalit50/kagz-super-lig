import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SignalList, SuspectBadge } from "@/features/admin/MatchFixingAdmin";
import { AdminTotpGate } from "@/features/admin/TotpGate";
import { useMatchFixingCases, useMe } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";

/**
 * Şüpheli maç (admin; GAME_DESIGN › Admin paneli ve güven › Şike tespiti). Kırmızı bülten buraya
 * bağlanır. Kulüp kulüp puan dökümü.
 */
export function MatchFixingPage() {
  const me = useMe();
  if (me.data?.user?.role !== "admin") {
    return (
      <>
        <PageTitle>Şüpheli maç</PageTitle>
        <Placeholder phase="Yetki yok">Bu sayfa yalnızca lig yöneticileri içindir.</Placeholder>
      </>
    );
  }
  return (
    <AdminTotpGate>
      <MatchFixingCase />
    </AdminTotpGate>
  );
}

function MatchFixingCase() {
  const { fixtureId } = useParams();
  const cases = useMatchFixingCases();
  const item = cases.data?.cases.find((c) => c.fixtureId === fixtureId);
  return (
    <div className="flex flex-col gap-4">
      <Link
        to="/admin?tab=fixing"
        className="flex min-h-11 items-center gap-1 self-start text-sm text-muted"
      >
        <ArrowLeft className="size-4" aria-hidden /> Şüpheli maçlar
      </Link>
      <PageTitle>Şüpheli maç</PageTitle>
      {cases.isPending && <LoadingList rows={3} />}
      {cases.error && <ErrorBox error={cases.error} />}
      {cases.data && !item && <p className="text-muted">Bu maç şüpheli maçlar listesinde yok.</p>}
      {item && (
        <>
          <p className="text-sm">
            <Link to={`/matches/${item.fixtureId}`} className="font-medium text-home underline">
              {item.homeName} {item.score.home}-{item.score.away} {item.awayName}
            </Link>{" "}
            <span className="text-muted">
              · {item.round}. hafta · {formatKickoff(item.playedAt)}
            </span>
          </p>
          {item.ownClub && (
            <p className="rounded-md bg-warning/10 p-2 text-sm">
              Bu senin kulübünün maçı: ceza veremez ve iddiayı karara bağlayamazsın. Başka bir admin
              karar verir.
            </p>
          )}
          {item.suspects.map((s) => (
            <Card key={s.clubId}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {s.clubName} <SuspectBadge suspect={s} />
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <SignalList suspect={s} />
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
