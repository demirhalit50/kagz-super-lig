import { useNavigate, useParams } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { SquadView } from "@/features/squad/SquadView";
import { useClub, useClubs, useMe } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * Kulübüm / kulüp detayı + kadro. `/club` kullanıcının kulübünü, `/clubs/:clubId` herhangi bir
 * kulübü gösterir. Giriş yapılmamışsa (Faz 2'de giriş ekranı gelecek) ilk kulüp gösterilir.
 */
export function ClubPage() {
  const { clubId: paramId } = useParams();
  const navigate = useNavigate();
  const me = useMe();
  const clubs = useClubs();
  const clubId = paramId ?? me.data?.user?.clubId ?? clubs.data?.[0]?.id;
  const club = useClub(clubId);

  return (
    <div>
      <PageTitle
        action={
          clubs.data && (
            <select
              aria-label="Kulüp seç"
              className="min-h-11 max-w-[50%] rounded-md border border-border bg-surface px-2 text-sm"
              value={clubId ?? ""}
              onChange={(e) => navigate(`/clubs/${e.target.value}`)}
            >
              {clubs.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )
        }
      >
        Kadro
      </PageTitle>

      {club.isLoading || (!clubId && clubs.isLoading) ? (
        <LoadingList />
      ) : club.error ? (
        <ErrorBox error={club.error} />
      ) : club.data ? (
        <>
          <div className="mb-4 flex items-center gap-3">
            <ClubBadge club={club.data.club} size="lg" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold">{club.data.club.name}</h2>
              <p className="text-sm text-muted">
                {club.data.club.ownerName ?? "Bot kulüp"} · {club.data.players.length} oyuncu · Ort.
                MY{" "}
                {Math.round(
                  club.data.players.reduce((s, p) => s + p.currentAbility, 0) /
                    Math.max(1, club.data.players.length),
                )}
              </p>
            </div>
          </div>
          <SquadView players={club.data.players} />
        </>
      ) : null}
    </div>
  );
}
