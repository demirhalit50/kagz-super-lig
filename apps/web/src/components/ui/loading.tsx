import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Yükleme iskeletinin biçimi (arayüz incelemesi, madde 14): gelecek içeriğe benzer, böylece veri
 * gelince sayfa zıplamaz ve ne beklediğin belli olur.
 * - `card`: başlık ve iki satır yazı (varsayılan).
 * - `player`: yuvarlak rozet, isim, alt satır ve sağda puan kutusu (kadro, PAF, açık artırma).
 * - `table`: tek kartta ince satırlar (puan durumu, sıralamalar).
 * - `fixture`: ev sahibi, skor, deplasman.
 * - `pitch`: saha ve altında satırlar (taktik).
 * - `profile`: kimlik başlığı ve kutular (oyuncu, menajer sayfası).
 */
export type LoadingKind = "card" | "player" | "table" | "fixture" | "pitch" | "profile";

/** Satırlar birbirinin kopyası görünmesin diye başlık genişlikleri sırayla değişir. */
const WIDTHS = ["w-2/5", "w-1/2", "w-1/3", "w-3/5"] as const;
const width = (i: number) => WIDTHS[i % WIDTHS.length];

const BOX = "rounded-lg border border-border bg-surface";

function CardRow({ i }: { i: number }) {
  return (
    <div className={cn(BOX, "flex min-h-20 flex-col justify-center gap-2 p-3")}>
      <Skeleton className={cn("h-4", width(i))} />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  );
}

function PlayerRow({ i }: { i: number }) {
  return (
    <div className={cn(BOX, "flex min-h-20 items-center gap-3 p-3")}>
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Skeleton className={cn("h-4", width(i))} />
        <Skeleton className="h-3 w-3/4" />
      </div>
      <Skeleton className="h-9 w-10 shrink-0" />
    </div>
  );
}

function TableRow({ i }: { i: number }) {
  return (
    <div className="flex h-11 items-center gap-3 px-3">
      <Skeleton className="h-3 w-4 shrink-0" />
      <Skeleton className="size-6 shrink-0 rounded-full" />
      <Skeleton className={cn("h-3", width(i))} />
      <span className="flex-1" />
      <Skeleton className="h-3 w-6 shrink-0" />
      <Skeleton className="h-3 w-8 shrink-0" />
    </div>
  );
}

function FixtureRow() {
  return (
    <div className={cn(BOX, "flex min-h-16 items-center gap-3 p-3")}>
      <Skeleton className="h-3 flex-1" />
      <Skeleton className="size-6 shrink-0 rounded-full" />
      <Skeleton className="h-7 w-14 shrink-0" />
      <Skeleton className="size-6 shrink-0 rounded-full" />
      <Skeleton className="h-3 flex-1" />
    </div>
  );
}

function Rows({ kind, rows }: { kind: LoadingKind; rows: number }) {
  const list = Array.from({ length: rows }, (_, i) => i);
  switch (kind) {
    case "player":
      return list.map((i) => <PlayerRow key={i} i={i} />);
    case "table":
      return (
        <div className={cn(BOX, "divide-y divide-border")}>
          {list.map((i) => (
            <TableRow key={i} i={i} />
          ))}
        </div>
      );
    case "fixture":
      return list.map((i) => <FixtureRow key={i} />);
    case "pitch":
      return (
        <>
          <Skeleton className="aspect-[4/5] w-full max-w-md self-center rounded-xl" />
          {list.map((i) => (
            <PlayerRow key={i} i={i} />
          ))}
        </>
      );
    case "profile":
      return (
        <>
          <div className={cn(BOX, "flex min-h-40 items-center gap-3 p-4")}>
            <Skeleton className="size-14 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="h-12 w-12 shrink-0" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
          {list.map((i) => (
            <CardRow key={i} i={i} />
          ))}
        </>
      );
    default:
      return list.map((i) => <CardRow key={i} i={i} />);
  }
}

/** Veri gelene kadar gösterilen iskelet; `kind` gelecek içeriğin biçimini seçer. */
export function LoadingList({ rows = 6, kind = "card" }: { rows?: number; kind?: LoadingKind }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Yükleniyor">
      <Rows kind={kind} rows={rows} />
    </div>
  );
}
