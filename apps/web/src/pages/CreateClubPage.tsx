import { ApiRequestError } from "@kagz/shared";
import { Shirt } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { ClubIdentityForm, DEFAULT_CLUB_IDENTITY } from "@/features/club/ClubIdentityForm";
import { useCreateClub, useMe } from "@/hooks/queries";
import { LoadingList, NoClubPlaceholder, PageTitle } from "./common";

export function createClubErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "club_name_taken") return "Bu ad ya da kısaltma başka bir kulüpte.";
    if (err.code === "user_has_club") return "Zaten bir kulübün var.";
    if (err.code === "league_full") return "Lig dolu; yeni kulüp kurulamıyor. Yöneticiye yaz.";
    if (err.code === "guest_cannot_own_club") return "Misafirler kulüp kuramaz.";
    if (err.status === 400) return "Bilgileri kontrol et.";
  }
  return "Kulüp kurulamadı. Biraz sonra tekrar dene.";
}

/**
 * Kulüp kurma (GAME_DESIGN › Kulüp kurma): kulübü olmayan menajer adı, kısaltmayı, stadyumu, iki
 * rengi ve forma tipini seçer. Kadroyu sunucu otomatik üretir.
 */
export function CreateClubPage() {
  const me = useMe();
  const navigate = useNavigate();
  const create = useCreateClub();

  const user = me.data?.user;
  if (me.isLoading) return <LoadingList rows={3} />;
  if (user?.clubId) return <Navigate to="/club" replace />;
  if (user?.role === "guest") {
    return (
      <>
        <PageTitle>Kulübünü kur</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Kulübünü kur</PageTitle>
      <p className="text-sm text-muted">
        Kulübünün adını, renklerini ve formasını seç. Oyuncuların lig ortalamasına yakın güçte
        otomatik oluşturulur. Ad ve renkler yalnızca lig ara dönemdeyken değişir.
      </p>
      <ClubIdentityForm
        initial={DEFAULT_CLUB_IDENTITY}
        submitLabel={
          <>
            <Shirt /> Kulübü kur
          </>
        }
        pendingLabel="Kuruluyor…"
        pending={create.isPending}
        serverError={create.error ? createClubErrorMessage(create.error) : null}
        onSubmit={(body) =>
          create.mutate(body, { onSuccess: () => navigate("/club", { replace: true }) })
        }
      />
    </div>
  );
}
