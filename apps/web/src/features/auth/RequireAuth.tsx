import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/queries";

/** Giriş kapısı: oturum yoksa giriş ekranına, sonra açılmak istenen sayfaya geri yönlendirir. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();

  if (me.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4" aria-busy="true">
        <Skeleton className="h-40 w-full max-w-sm" />
      </div>
    );
  }
  if (me.error) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center">
        <p role="alert" className="text-sm">
          Sunucuya ulaşılamadı.
        </p>
        <Button variant="outline" onClick={() => void me.refetch()}>
          Tekrar dene
        </Button>
      </div>
    );
  }
  if (!me.data?.user) {
    const next = location.pathname + location.search;
    const to = next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
    return <Navigate to={to} replace />;
  }
  return <>{children}</>;
}

/** Yalnızca uygulama içi yollara geri dönülür ("//evil.com" gibi dış adresler reddedilir). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) {
    return "/";
  }
  return next;
}
