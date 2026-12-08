import { PUSH_TOPIC_LABELS, PUSH_TOPICS, type PushTopic } from "@kagz/shared";
import { BellOff, BellRing } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePushDevice, usePushSettings, useUpdatePushPreferences } from "@/hooks/queries";
import {
  PushError,
  currentPushEndpoint,
  disablePush,
  enablePush,
  pushPermission,
  pushSupport,
} from "@/lib/push";
import { cn } from "@/lib/utils";
import { ErrorBox } from "@/pages/common";

const ERRORS: Record<PushError["reason"], string> = {
  denied:
    "Bildirim izni verilmedi. Tarayıcının site ayarlarından bu siteye bildirim izni verip yeniden dene.",
  "no-worker": "Uygulama henüz tam yüklenmedi. Sayfayı yenileyip yeniden dene.",
  failed: "Bu cihaz kaydedilemedi. Biraz sonra yeniden dene.",
};

/**
 * Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi): bu cihazda aç / kapat ve
 * türlere göre tercihler. İzin sorusu yalnızca "Aç" düğmesine basınca çıkar.
 */
export function PushNotificationsCard() {
  const settings = usePushSettings();
  const update = useUpdatePushPreferences();
  const device = usePushDevice();
  const support = pushSupport();
  /** Bu cihazın kayıtlı adresi: undefined okunuyor, null kayıt yok. */
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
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

  const turnOn = async (publicKey: string) => {
    setBusy(true);
    setProblem(null);
    try {
      const body = await enablePush(publicKey);
      await device.mutateAsync({ add: body });
      setEndpoint(body.endpoint);
    } catch (err) {
      setProblem(err instanceof PushError ? ERRORS[err.reason] : ERRORS.failed);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const removed = (await disablePush()) ?? endpoint;
      if (removed) await device.mutateAsync({ remove: removed });
      setEndpoint(null);
    } catch {
      setProblem("Bildirim kapatılamadı. Biraz sonra yeniden dene.");
    } finally {
      setBusy(false);
    }
  };

  const data = settings.data;
  const on = !!endpoint;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Telefon bildirimi</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {settings.isLoading && <Skeleton className="h-40 w-full" />}
        {settings.error && <ErrorBox error={settings.error} />}
        {data && (
          <>
            <p className="text-sm text-muted">
              Maçın başlamadan az önce, teklifin geçilince, takas ve dostluk maçı tekliflerinde,
              kulübüne trol yapılınca ve duyurularda telefonuna bildirim gelir. Bildirimler
              sınırlıdır: fazlası ve gece gelenler (maç hariç) yalnızca mesaj kutusunda kalır.
            </p>
            {!data.enabled ? (
              <Notice>Lig şu an bildirim göndermiyor.</Notice>
            ) : support === "ios-install" ? (
              <Notice>
                iPhone'da bildirim için siteyi önce ana ekrana ekle: Safari'de Paylaş düğmesine,
                sonra "Ana Ekrana Ekle"ye dokun. Ardından uygulamayı ana ekrandan açıp buradan
                bildirimi aç.
              </Notice>
            ) : support === "unsupported" ? (
              <Notice>Bu tarayıcı bildirim desteklemiyor.</Notice>
            ) : !on && pushPermission() === "denied" ? (
              <Notice>{ERRORS.denied}</Notice>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm" role="status">
                  {endpoint === undefined
                    ? "Bu cihaz okunuyor…"
                    : on
                      ? "Bu cihazda bildirim açık."
                      : "Bu cihazda bildirim kapalı."}
                </p>
                {endpoint !== undefined &&
                  (on ? (
                    <Button type="button" variant="secondary" disabled={busy} onClick={turnOff}>
                      <BellOff /> Kapat
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      disabled={busy || !data.publicKey}
                      onClick={() => data.publicKey && turnOn(data.publicKey)}
                    >
                      <BellRing /> Bu cihazda aç
                    </Button>
                  ))}
              </div>
            )}
            {problem && (
              <p role="alert" className="text-sm text-danger">
                {problem}
              </p>
            )}
            {data.devices > 0 && (
              <p className="text-xs text-muted">Kayıtlı cihaz sayın: {data.devices}</p>
            )}
            <ul className="flex flex-col divide-y divide-border">
              {PUSH_TOPICS.map((topic) => (
                <TopicRow
                  key={topic}
                  topic={topic}
                  on={data.preferences[topic]}
                  disabled={update.isPending}
                  onChange={(value) => update.mutate({ [topic]: value })}
                />
              ))}
            </ul>
            {update.error && (
              <p role="alert" className="text-sm text-danger">
                Tercih kaydedilemedi. Biraz sonra tekrar dene.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
    >
      {children}
    </p>
  );
}

function TopicRow({
  topic,
  on,
  disabled,
  onChange,
}: {
  topic: PushTopic;
  on: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const { title, description } = PUSH_TOPIC_LABELS[topic];
  const id = `push-topic-${topic}`;
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div>
        <p id={id} className="text-sm font-medium">
          {title}
        </p>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-60",
          "before:absolute before:-inset-2 before:content-['']",
          on ? "border-home bg-home" : "border-border bg-surface-2",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-full bg-white transition-all",
            on ? "left-6" : "left-0.5",
          )}
        />
      </button>
    </li>
  );
}
