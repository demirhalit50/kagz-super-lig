import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Gavel,
  Heart,
  Lock,
  Sprout,
  Trophy,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";
import { useMe } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/**
 * "Nasıl oynanır" turu (ROADMAP Faz 3 › İlk test sezonu hazırlığı). İçerik yalnızca
 * GAME_DESIGN'daki kurallardan: Lig ve sezon yapısı (maç günleri, taktik teslimi), Gelişim,
 * Transfer: açık artırma. Takım ve hafta sayısı yazılmaz (lig büyüyebilir).
 */
export interface TourStep {
  key: string;
  title: string;
  icon: ReactNode;
  points: string[];
}

const MANAGER_START: TourStep = {
  key: "start",
  title: "Kulübünü sen yönetirsin",
  icon: <Trophy />,
  points: [
    "Her menajer bir kulüp yönetir: kadro, taktik, transfer, antrenör ve genç takım.",
    "Maçlar sunucuda belirli saatlerde oynanır; maçı canlı oynamazsın.",
    "Maçtan önce taktiğini kaydedersin, maç senin kurduğun düzenle oynanır.",
  ],
};

const GUEST_START: TourStep = {
  key: "start",
  title: "Misafir olarak izlersin",
  icon: <Heart />,
  points: [
    "Kulüp yönetmezsin; maçları, tabloyu ve haberleri takip edersin.",
    "Bir favori takım seçersin; ana sayfadan değiştirebilirsin.",
    "Maçlar sunucuda belirli saatlerde oynanır.",
  ],
};

const MATCHDAYS: TourStep = {
  key: "matchdays",
  title: "Maç günleri",
  icon: <CalendarDays />,
  points: [
    "Haftada iki maç günü vardır, maçlar sabit saatte başlar.",
    "Lig çift devrelidir: herkes herkesle bir evinde, bir deplasmanda oynar.",
    "Galibiyet 3, beraberlik 1 puan. Tarihler ve puan tablosu Fikstür'de.",
  ],
};

const TACTIC_LOCK: TourStep = {
  key: "tactic",
  title: "Taktik",
  icon: <Lock />,
  points: [
    "Taktiği maç başlayana kadar değiştirebilirsin.",
    "Taktik kaydetmeyen, son kaydettiği taktikle oynar.",
    "Sıradaki maçın ve taktiğinin durumu ana sayfada görünür.",
  ],
};

const DEVELOPMENT: TourStep = {
  key: "development",
  title: "Gelişim",
  icon: <Sprout />,
  points: [
    "Oyuncular her sabah antrenman yapıp biraz gelişir; gençler daha hızlı gelişir. Antrenman raporu antrenman sayfasında.",
    "Düzenli oynayan ve iyi maç puanı alan oyuncu daha hızlı gelişir; antrenman odağı ve antrenör de etkiler.",
    "Özellik antrenmanı: 6 antrenman puanını en çok 3 oyuncuya dağıt; seçtiğin özellik puana göre birkaç haftada artar.",
    "Oyuncu potansiyelini hiçbir zaman geçemez. Potansiyel sana bir aralık olarak görünür.",
  ],
};

const TRANSFER: TourStep = {
  key: "transfer",
  title: "Transfer: açık artırma",
  icon: <Gavel />,
  points: [
    "Oyuncu açık artırmadan alınır; transfer dönemi açıkken menajerler arasında takas da yapılır.",
    "Teklif verdiğin para bütçenden bloke edilir; teklifin geçilirse hemen geri gelir.",
    "Son 10 dakikada teklif gelirse süre 10 dakika uzar.",
  ],
};

export function tourSteps(isGuest: boolean): TourStep[] {
  return isGuest
    ? [GUEST_START, MATCHDAYS, DEVELOPMENT, TRANSFER]
    : [MANAGER_START, MATCHDAYS, TACTIC_LOCK, DEVELOPMENT, TRANSFER];
}

const seenKey = (userId: string) => `kagz.howToPlay.seen.${userId}`;

function readSeen(userId: string): boolean {
  try {
    return globalThis.localStorage?.getItem(seenKey(userId)) === "1";
  } catch {
    // Depolama kapalıysa (gizli sekme) turu her girişte göstermek yerine hiç gösterme.
    return true;
  }
}

export function markTourSeen(userId: string) {
  try {
    globalThis.localStorage?.setItem(seenKey(userId), "1");
  } catch {
    // Depolama kapalı: yapacak bir şey yok.
  }
}

function StepView({ step }: { step: TourStep }) {
  return (
    <div className="flex flex-col gap-3">
      <span className="flex size-12 items-center justify-center rounded-full bg-home/15 text-home [&_svg]:size-6">
        {step.icon}
      </span>
      <ul className="flex flex-col gap-2 text-sm">
        {step.points.map((p) => (
          <li key={p} className="flex gap-2">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-home" aria-hidden />
            <span>{p}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Adım adım tur penceresi. */
export function HowToPlayDialog({ isGuest, onClose }: { isGuest: boolean; onClose: () => void }) {
  const steps = tourSteps(isGuest);
  const [index, setIndex] = useState(0);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const drag = useSheetDrag(onClose);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div
        className="sheet-backdrop absolute inset-0 bg-black/60"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={drag.panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="sheet-panel pb-safe relative flex max-h-[88dvh] w-full flex-col overflow-y-auto rounded-t-xl border border-border bg-surface md:max-w-md md:rounded-xl"
      >
        <SheetPill />
        <div {...drag.handleProps} className="flex items-start gap-3 border-b border-border p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">
              Nasıl oynanır · {index + 1}/{steps.length}
            </p>
            <h2 id={titleId} className="text-lg font-bold">
              {step.title}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Turu kapat"
            className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="p-4">
          <StepView step={step} />
        </div>
        <div className="flex items-center justify-center gap-1.5 pb-2" aria-hidden>
          {steps.map((s, i) => (
            <span
              key={s.key}
              className={cn("size-2 rounded-full", i === index ? "bg-home" : "bg-surface-2")}
            />
          ))}
        </div>
        <div className="flex gap-2 border-t border-border p-4">
          {index > 0 ? (
            <Button type="button" variant="outline" onClick={() => setIndex(index - 1)}>
              <ChevronLeft /> Geri
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={onClose}>
              Atla
            </Button>
          )}
          <Button
            type="button"
            className="flex-1"
            onClick={() => (last ? onClose() : setIndex(index + 1))}
          >
            {last ? (
              "Başlayalım"
            ) : (
              <>
                İleri <ChevronRight />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Turu açıp kapatan durum; kapatınca kullanıcı için "görüldü" işaretlenir. */
export function useHowToPlay() {
  const me = useMe();
  const user = me.data?.user ?? null;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    if (user) markTourSeen(user.id);
    setOpen(false);
  }, [user]);
  return { user, open, setOpen, close };
}

/** İlk girişte turu kendiliğinden açar (kişi başına bir kez; telefonun hafızasında). */
export function HowToPlayAutoOpen() {
  const { user, open, setOpen, close } = useHowToPlay();
  const { pathname } = useLocation();
  const userId = user?.id;
  useEffect(() => {
    if (userId && pathname !== "/how-to-play" && !readSeen(userId)) setOpen(true);
    // Yalnızca kullanıcı belli olunca bir kez bakılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  if (!open || !user) return null;
  return <HowToPlayDialog isGuest={user.role === "guest"} onClose={close} />;
}

/** Bütün adımlar tek sayfada (menüden ve ana sayfadan açılır). */
export function HowToPlayContent({ isGuest }: { isGuest: boolean }) {
  return (
    <ol className="flex flex-col gap-3">
      {tourSteps(isGuest).map((s, i) => (
        <li key={s.key} className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-3 font-display text-base font-semibold">
            {i + 1}. {s.title}
          </h2>
          <StepView step={s} />
        </li>
      ))}
    </ol>
  );
}
