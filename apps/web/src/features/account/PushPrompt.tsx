import { BellRing, Check, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePushDevice, usePushSettings } from "@/hooks/queries";
import {
  PushError,
  currentPushEndpoint,
  enablePush,
  pushPermission,
  pushSupport,
} from "@/lib/push";

/** "Sonra" denince kart bu kadar gün görünmez. */
const SNOOZE_DAYS = 3;
const SNOOZE_KEY = "kagz.pushPrompt.snoozedAt";

function snoozed(): boolean {
  try {
    const at = Number(localStorage.getItem(SNOOZE_KEY));
    return !!at && Date.now() - at < SNOOZE_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Ana sayfada bildirim çağrısı (Burak isteği, 2026-12-20: kimse Hesabım'a girip bildirimi
 * açmıyordu). Bu cihazda bildirim kapalıysa tek dokunuşla açtırır; iPhone'da site ana ekrana
 * eklenmeden bildirim olmadığı için adımları gösterir. Tarayıcı izni engellediyse, lig bildirim
 * göndermiyorsa ya da tarayıcı desteklemiyorsa görünmez. "Sonra" birkaç gün gizler.
 */
export function PushPrompt() {
  const settings = usePushSettings();
  const device = usePushDevice();
  const support = pushSupport();
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [hidden, setHidden] = useState(snoozed);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    currentPushEndpoint()
      .then((e) => live && setEndpoint(e))
      .catch(() => live && setEndpoint(null));
    return () => {
      live = false;
    };
  }, []);

  const later = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now()));
    } catch {
      // Tarayıcı depolamaya izin vermiyorsa yalnızca bu açılışta gizlenir.
    }
    setHidden(true);
  };

  const data = settings.data;
  if (hidden || !data?.enabled || support === "unsupported") return null;
  if (support === "ok" && (endpoint !== null || pushPermission() === "denied") && !done)
    return null;

  const turnOn = async () => {
    if (!data.publicKey) return;
    setBusy(true);
    setProblem(null);
    try {
      const body = await enablePush(data.publicKey);
      await device.mutateAsync({ add: body });
      setDone(true);
    } catch (err) {
      setProblem(
        err instanceof PushError && err.reason === "denied"
          ? "İzin verilmedi. İstersen sonra Hesabım'dan açabilirsin."
          : "Bildirim açılamadı. Biraz sonra yeniden dene.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      role="region"
      aria-label="Telefon bildirimi"
      className="relative flex flex-col gap-3 border-home/50 bg-linear-to-br from-home/20 to-surface p-4"
    >
      {!done && (
        <button
          type="button"
          onClick={later}
          aria-label="Sonra hatırlat"
          className="absolute top-1 right-1 grid size-11 place-items-center rounded-md text-muted hover:text-foreground"
        >
          <X className="size-5" />
        </button>
      )}
      {done ? (
        <p className="flex items-center gap-2 font-semibold" role="status">
          <Check className="size-5 text-success" aria-hidden /> Bildirimler açık. Maçından önce
          telefonuna haber gelecek.
        </p>
      ) : support === "ios-install" ? (
        <>
          <p className="pr-10 font-display text-lg font-bold">Maç başlarken haber verelim</p>
          <p className="text-sm text-muted">
            iPhone'da bildirim için siteyi bir kez ana ekrana eklemen gerekiyor:
          </p>
          <ol className="flex flex-col gap-2 text-sm">
            <li className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-home font-bold text-background">
                1
              </span>
              Safari'de alttaki <Share className="size-4 shrink-0 text-home" aria-label="Paylaş" />{" "}
              düğmesine dokun.
            </li>
            <li className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-home font-bold text-background">
                2
              </span>
              <SquarePlus className="size-4 shrink-0 text-home" aria-hidden /> "Ana Ekrana Ekle"yi
              seç.
            </li>
            <li className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-home font-bold text-background">
                3
              </span>
              Ana ekrandaki KAGZ simgesinden aç: bu kart orada tek dokunuşla bildirimi açar.
            </li>
          </ol>
        </>
      ) : (
        <>
          <p className="pr-10 font-display text-lg font-bold">Maç başlarken haber verelim mi?</p>
          <p className="text-sm text-muted">
            Maçın başlamadan önce, teklifin geçilince ve duyurularda telefonuna bildirim gelir.
          </p>
          <Button
            type="button"
            className="min-h-12 text-base"
            disabled={busy || !data.publicKey}
            onClick={turnOn}
          >
            <BellRing /> Bildirimleri aç
          </Button>
        </>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </Card>
  );
}
