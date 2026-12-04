import { ADMIN_REASON_MIN, CLUB_SLOGAN_MAX, type Club } from "@kagz/shared";
import { PawPrint, Pencil } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { MascotView } from "@/components/Mascot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminRemoveMascot, useAdminRemoveSlogan, useSetSlogan } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";

/**
 * Kulüp sayfasında maskot ve slogan (GAME_DESIGN › Kulüp maskotu ve sloganı). Herkes görür;
 * menajer sloganını burada yazar, maskotunu "Maskot" sayfasında seçer. Admin uygunsuz sloganı ve
 * yüklenen maskot görselini gerekçeyle kaldırır.
 */
export function ClubIdentity({
  club,
  isOwn,
  isAdmin,
}: {
  club: Club;
  isOwn: boolean;
  isAdmin: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (!isFeatureReady("mascot")) return null;
  if (!club.mascot && !club.slogan && !isOwn && !isAdmin) return null;

  return (
    <section aria-label="Maskot ve slogan" className="mb-4 flex flex-col gap-2">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
        {club.mascot ? (
          <MascotView mascot={club.mascot} club={club} className="size-14 shrink-0" />
        ) : (
          isOwn && (
            <Link
              to="/club/mascot"
              aria-label="Maskot seç"
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-border text-muted"
            >
              <PawPrint className="size-6" aria-hidden />
            </Link>
          )
        )}
        <div className="min-w-0 flex-1">
          {club.mascot?.name && (
            <p className="truncate text-xs text-muted">Maskot: {club.mascot.name}</p>
          )}
          {editing ? (
            <SloganForm initial={club.slogan ?? ""} onDone={() => setEditing(false)} />
          ) : club.slogan ? (
            <p className="font-display text-base font-semibold italic">“{club.slogan}”</p>
          ) : (
            isOwn && <p className="text-sm text-muted">Henüz sloganın yok.</p>
          )}
        </div>
        {isOwn && !editing && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sloganı düzenle"
            onClick={() => setEditing(true)}
          >
            <Pencil />
          </Button>
        )}
      </div>
      {isAdmin && club.slogan && <AdminRemove clubId={club.id} what="slogan" />}
      {isAdmin && club.mascot?.kind === "image" && <AdminRemove clubId={club.id} what="mascot" />}
    </section>
  );
}

function SloganForm({ initial, onDone }: { initial: string; onDone: () => void }) {
  const [value, setValue] = useState(initial);
  const save = useSetSlogan();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(value.trim(), { onSuccess: onDone });
      }}
    >
      <label htmlFor="club-slogan" className="sr-only">
        Slogan
      </label>
      <Input
        id="club-slogan"
        value={value}
        maxLength={CLUB_SLOGAN_MAX}
        placeholder="Ör. Ya hep ya hiç"
        autoFocus
        onChange={(e) => setValue(e.target.value)}
      />
      <p className="text-xs text-muted">
        Herkes görür. En fazla {CLUB_SLOGAN_MAX} karakter; boş bırakırsan slogan kalkar.
      </p>
      {save.error && (
        <p role="alert" className="text-sm text-danger">
          Slogan kaydedilemedi.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}

/** Admin: uygunsuz sloganı ya da yüklenen maskotu gerekçeyle kaldırır (işlem kaydına düşer). */
function AdminRemove({ clubId, what }: { clubId: string; what: "slogan" | "mascot" }) {
  const [reason, setReason] = useState("");
  const removeSlogan = useAdminRemoveSlogan();
  const removeMascot = useAdminRemoveMascot();
  const remove = what === "slogan" ? removeSlogan : removeMascot;
  const ok = reason.trim().length >= ADMIN_REASON_MIN;
  const noun = what === "slogan" ? "Sloganı" : "Maskotu";
  const id = `${what}-remove-reason`;
  return (
    <details className="rounded-lg border border-border bg-surface text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-muted">
        Admin: {noun.toLocaleLowerCase("tr")} kaldır
      </summary>
      <form
        className="flex flex-col gap-2 px-3 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) remove.mutate({ clubId, reason: reason.trim() });
        }}
      >
        <label htmlFor={id} className="sr-only">
          Gerekçe
        </label>
        <Input
          id={id}
          placeholder="Gerekçe"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {remove.error && (
          <p role="alert" className="text-sm text-danger">
            Kaldırılamadı.
          </p>
        )}
        <Button type="submit" variant="outline" disabled={remove.isPending || !ok}>
          {noun} kaldır
        </Button>
      </form>
    </details>
  );
}

/** Maç öncesi: iki takımın maskotu karşı karşıya (ikisinde de yoksa hiçbir şey çizilmez). */
export function MascotFaceOff({ home, away }: { home?: Club; away?: Club }) {
  if (!isFeatureReady("mascot") || (!home?.mascot && !away?.mascot)) return null;
  const side = (club: Club | undefined) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
      {club?.mascot ? (
        <MascotView mascot={club.mascot} club={club} className="size-20" />
      ) : (
        <span className="inline-flex size-20 items-center justify-center rounded-full border-2 border-dashed border-border text-muted">
          ?
        </span>
      )}
      <span className="max-w-full truncate text-sm font-semibold">
        {club?.mascot?.name ?? club?.name ?? "?"}
      </span>
      {club?.slogan && <span className="text-xs text-muted italic">“{club.slogan}”</span>}
    </div>
  );
  return (
    <section
      aria-label="Maskotlar"
      className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4"
    >
      {side(home)}
      <span className="font-display text-xl font-bold text-muted">VS</span>
      {side(away)}
    </section>
  );
}

/** Müzenin başı: kulübün maskotu ve sloganı. */
export function MuseumIdentity({ club }: { club: Club }) {
  if (!isFeatureReady("mascot") || (!club.mascot && !club.slogan)) return null;
  return (
    <section
      aria-label="Maskot ve slogan"
      className="flex items-center gap-4 rounded-lg border border-border bg-surface p-4"
    >
      {club.mascot && <MascotView mascot={club.mascot} club={club} className="size-20 shrink-0" />}
      <div className="min-w-0">
        {club.mascot?.name && <p className="text-sm text-muted">Maskot: {club.mascot.name}</p>}
        {club.slogan && (
          <p className="font-display text-lg font-semibold italic">“{club.slogan}”</p>
        )}
      </div>
    </section>
  );
}
