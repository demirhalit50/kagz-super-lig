import { Component, Suspense, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { LoadingList } from "@/components/ui/loading";

type BoundaryProps = { resetKey: string; children: ReactNode };
type BoundaryState = { failed: boolean; key: string };

/** Sayfa çizilirken ya da parçası indirilirken hata olursa kabuk ayakta kalır. */
class Boundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  /** Başka sayfaya gidilince hata ekranı kalkar. */
  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-sm">
        <p className="font-medium">Sayfa yüklenemedi.</p>
        <p className="mt-1 text-muted">Bağlantını kontrol edip yeniden dene.</p>
        <Button className="mt-3 min-h-11" onClick={() => window.location.reload()}>
          Yeniden dene
        </Button>
      </div>
    );
  }
}

/**
 * Sayfalar ayrı parçalar hâlinde yüklenir (App.tsx › `lazyPage`): parça beklenirken iskelet,
 * indirilemezse "yeniden dene" görünür; üst çubuk ve menü yerinde kalır.
 */
export function PageBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <Boundary resetKey={pathname}>
      <Suspense fallback={<LoadingList rows={4} />}>{children}</Suspense>
    </Boundary>
  );
}
