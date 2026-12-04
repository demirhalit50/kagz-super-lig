import { EMAIL_TOPIC_LABELS, EMAIL_TOPICS, type EmailTopic } from "@kagz/shared";
import { MailWarning } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmailSettings, useUpdateEmailPreferences } from "@/hooks/queries";
import { ErrorBox } from "@/pages/common";
import { cn } from "@/lib/utils";

/**
 * E-posta tercihleri (GAME_DESIGN › Teknik notlar › E-posta): hatırlatma ve duyuru türleri tek tek
 * kapatılır. Şifre sıfırlama ve davet e-postaları her zaman gider.
 */
export function EmailPreferencesCard() {
  const settings = useEmailSettings();
  const update = useUpdateEmailPreferences();

  return (
    <Card>
      <CardHeader>
        <CardTitle>E-posta bildirimleri</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {settings.isLoading && <Skeleton className="h-40 w-full" />}
        {settings.error && <ErrorBox error={settings.error} />}
        {settings.data && (
          <>
            <p className="text-sm text-muted">
              E-postalar <span className="break-all text-foreground">{settings.data.email}</span>{" "}
              adresine gider. Hatırlatmalar saatte en çok bir e-postada toplanır; şifre sıfırlama ve
              davet e-postaları her zaman gider.
            </p>
            {!settings.data.enabled && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
              >
                <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden />
                Lig şu an e-posta göndermiyor. Tercihlerin kaydedilir, e-posta açılınca geçerli
                olur.
              </p>
            )}
            <ul className="flex flex-col divide-y divide-border">
              {EMAIL_TOPICS.map((topic) => (
                <TopicRow
                  key={topic}
                  topic={topic}
                  on={settings.data.preferences[topic]}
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

function TopicRow({
  topic,
  on,
  disabled,
  onChange,
}: {
  topic: EmailTopic;
  on: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const { title, description } = EMAIL_TOPIC_LABELS[topic];
  const id = `email-topic-${topic}`;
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
