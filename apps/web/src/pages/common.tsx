import { Link } from "react-router-dom";
import { useMe } from "@/hooks/queries";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="text-xl font-bold md:text-2xl">{children}</h1>
      {action}
    </div>
  );
}

export function LoadingList({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full" />
      ))}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "Bilinmeyen hata";
  return (
    <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-sm">
      Veri yüklenemedi: {message}
    </div>
  );
}

export function Placeholder({ phase, children }: { phase: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted">
      <p className="mb-1 font-semibold text-foreground">{phase}</p>
      {children}
    </div>
  );
}

/** Kulübü olmayan kullanıcıya: misafirse takım yönetemeyeceği, değilse kulüp kurma bağlantısı. */
export function NoClubPlaceholder() {
  const guest = useMe().data?.user?.role === "guest";
  return guest ? (
    <Placeholder phase="Misafirsin">
      Misafirler takım yönetemez. Maçları izleyebilir, favori takımını seçip iddia oynayabilirsin.
    </Placeholder>
  ) : (
    <Placeholder phase="Kulübün yok">
      Henüz bir kulübün yok.{" "}
      <Link to="/create-club" className="font-medium text-home underline">
        Kulübünü kur
      </Link>
    </Placeholder>
  );
}
