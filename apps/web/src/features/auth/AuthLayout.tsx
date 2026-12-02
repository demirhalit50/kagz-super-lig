import type { ReactNode } from "react";
import { LogoStacked } from "@/components/brand/Logo";

/** Giriş ve şifre belirleme ekranlarının ortak, ortalanmış iskeleti. */
export function AuthLayout({
  subtitle,
  children,
  footer,
}: {
  subtitle: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 flex justify-center" aria-label="KAGZ Süper Lig">
          <LogoStacked />
        </h1>
        <p className="mb-6 text-center text-sm text-muted">{subtitle}</p>
        {children}
        {footer}
      </div>
    </main>
  );
}

/** Kart görünümlü form kabı. */
export const authCardClass = "flex flex-col gap-4 rounded-lg border border-border bg-surface p-5";

/** Form altındaki hata kutusu (ekran okuyucu için role="alert"). */
export function FormError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="alert"
      className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
    >
      {children}
    </p>
  );
}
