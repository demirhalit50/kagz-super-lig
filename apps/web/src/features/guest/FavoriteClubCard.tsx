import { ApiRequestError } from "@kagz/shared";
import { Heart } from "lucide-react";
import { ClubBadge } from "@/components/ClubBadge";
import { useBettingBoard, useClubs, useMe, useSetFavoriteClub } from "@/hooks/queries";

/** Kullanıcı misafir mi (GAME_DESIGN › Misafir). */
export function useIsGuest(): boolean {
  return useMe().data?.user?.role === "guest";
}

function favoriteErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError && err.status === 404) return "Kulüp bulunamadı.";
  return "Favori kaydedilemedi. Biraz sonra tekrar dene.";
}

/**
 * Misafirin favori takımı: seçim ve ödül açıklaması. Favori istendiği zaman değişir; bir maçın
 * ödülü maçın taktik kilidi anındaki (maça 1 saat kala) favoriye göre verilir.
 */
export function FavoriteClubCard() {
  const me = useMe();
  const clubs = useClubs();
  const save = useSetFavoriteClub();
  const rules = useBettingBoard().data?.rules;
  const user = me.data?.user;
  if (user?.role !== "guest") return null;
  const favId = user.favoriteClubId ?? null;
  const fav = clubs.data?.find((c) => c.id === favId);
  const sorted = [...(clubs.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, "tr"));

  return (
    <section
      aria-label="Favori takımın"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex items-center gap-3">
        {fav ? (
          <ClubBadge club={fav} size="lg" />
        ) : (
          <Heart className="size-8 text-muted" aria-hidden />
        )}
        <div className="min-w-0">
          <p className="text-xs text-muted">Misafirsin · favori takımın</p>
          <p className="truncate font-semibold">{fav?.name ?? "Henüz seçmedin"}</p>
        </div>
      </div>
      <label htmlFor="favorite-club" className="sr-only">
        Favori takım
      </label>
      <select
        id="favorite-club"
        value={favId ?? ""}
        disabled={save.isPending || !clubs.data}
        onChange={(e) => e.target.value && save.mutate(e.target.value)}
        className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
      >
        {!favId && <option value="">Takım seç</option>}
        {sorted.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.shortName})
          </option>
        ))}
      </select>
      <p className="text-xs text-muted">
        Favori takımın kazandığı maçta {rules?.winReward ?? "…"}, berabere kaldığı maçta{" "}
        {rules?.drawReward ?? "…"}, kaybettiği maçta {rules?.lossReward ?? "…"} jeton kazanırsın;
        jetonla iddia oynar, kara marketten kişisel eşya alırsın. Favorini istediğin zaman
        değiştirebilirsin; ödül, maçtan 1 saat önce favorin olan takıma göre verilir.
      </p>
      {save.error && (
        <p role="alert" className="text-sm text-danger">
          {favoriteErrorMessage(save.error)}
        </p>
      )}
    </section>
  );
}
