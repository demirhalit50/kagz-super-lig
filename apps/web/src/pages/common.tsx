import { Link } from "react-router";
import { useMe } from "@/hooks/queries";
import type { ReactNode } from "react";
import { Hourglass } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { FEATURES, isComingSoonError, isFeatureReady, type FeatureKey } from "@/lib/features";

/** Sayfa başlığı; solundaki ince çizgi kulübün rengindedir (`--club-color`, AppShell verir). */
export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="flex min-w-0 items-center gap-2.5 text-xl font-bold md:text-2xl">
        <span
          aria-hidden="true"
          className="h-6 w-1 shrink-0 rounded-full bg-[var(--club-color,var(--color-primary))]"
        />
        <span className="min-w-0">{children}</span>
      </h1>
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

/** Sunucusu henüz hazır olmayan özellik için kart (lib/features.ts). */
export function ComingSoon({ feature }: { feature?: FeatureKey }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted">
      <Hourglass className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>
        <span className="font-semibold text-foreground">
          {feature ? `${FEATURES[feature].label}: yakında` : "Yakında"}
        </span>
        <br />
        Bu özellik hazırlanıyor; sunucusu hazır olunca burada açılacak.
      </p>
    </div>
  );
}

/** Özellik hazır değilse sayfa yerine başlık ve "Yakında" kartı gösterir. */
export function FeatureGate({ feature, children }: { feature: FeatureKey; children: ReactNode }) {
  if (isFeatureReady(feature)) return <>{children}</>;
  return (
    <>
      <PageTitle>{FEATURES[feature].label}</PageTitle>
      <ComingSoon feature={feature} />
    </>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (isComingSoonError(error)) return <ComingSoon />;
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
