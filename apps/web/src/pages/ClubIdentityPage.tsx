import { ApiRequestError, type CreateClubBody } from "@kagz/shared";
import { ChevronLeft, Save } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ClubIdentityForm } from "@/features/club/ClubIdentityForm";
import { useClubIdentity, useMe, useUpdateClubIdentity } from "@/hooks/queries";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

export function identityErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "identity_locked")
      return "Kulüp kimliği yalnızca lig ara dönemdeyken değişir.";
    if (err.code === "no_changes") return "Hiçbir şeyi değiştirmedin.";
    if (err.code === "club_name_taken") return "Bu ad ya da kısaltma başka bir kulüpte.";
    if (err.code === "no_club") return "Önce bir kulübün olmalı.";
    if (err.status === 400) return "Bilgileri kontrol et.";
  }
  return "Kaydedilemedi. Biraz sonra tekrar dene.";
}

/**
 * Kulüp kimliği (GAME_DESIGN › Kulüp kurma, Ligi iptal et › Ara dönem): kulüp adı, kısaltma,
 * stadyum adı, iki renk ve forma tipi yalnızca lig ara dönemdeyken ve sınırsız değişir.
 */
export function ClubIdentityPage() {
  const me = useMe();
  const hasClub = Boolean(me.data?.user?.clubId);
  const identity = useClubIdentity(hasClub);
  const update = useUpdateClubIdentity();
  const [saved, setSaved] = useState(false);

  const back = (
    <Link to="/club" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted">
      <ChevronLeft className="size-4" aria-hidden /> Kulübüm
    </Link>
  );

  if (me.isLoading || identity.isLoading) return <LoadingList rows={3} />;
  if (!hasClub) {
    return (
      <>
        <PageTitle>Kulüp kimliği</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }
  if (identity.error || !identity.data) return <ErrorBox error={identity.error} />;
  const { identity: current, canChange } = identity.data;

  const onSubmit = (body: CreateClubBody) => {
    // Yalnızca değişen alanlar gönderilir (sunucu işlem kaydına bunları yazar).
    const changed = Object.fromEntries(
      (Object.keys(body) as (keyof CreateClubBody)[])
        .filter((k) => body[k] !== current[k])
        .map((k) => [k, body[k]]),
    );
    setSaved(false);
    update.mutate(changed, { onSuccess: () => setSaved(true) });
  };

  return (
    <div className="flex flex-col gap-4">
      {back}
      <PageTitle>Kulüp kimliği</PageTitle>
      <p role="status" className="text-sm text-muted">
        {canChange
          ? "Lig ara dönemde: adı, kısaltmayı, stadyumu, renkleri ve formayı sınırsız değiştirebilirsin. Yeni sezon başlayınca kilitlenir."
          : "Kulüp adı, kısaltma, stadyum adı ve renkler yalnızca lig ara dönemdeyken (lig iptal edilip ya da sıfırlanıp yeni sezon başlayana kadar) değişir."}
      </p>
      {saved && !update.isPending && (
        <p className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm">
          Kaydedildi.
        </p>
      )}
      <ClubIdentityForm
        key={JSON.stringify(current)}
        initial={current}
        submitLabel={
          <>
            <Save /> Kaydet
          </>
        }
        pendingLabel="Kaydediliyor…"
        pending={update.isPending}
        disabled={!canChange}
        serverError={update.error ? identityErrorMessage(update.error) : null}
        onSubmit={onSubmit}
      />
    </div>
  );
}
