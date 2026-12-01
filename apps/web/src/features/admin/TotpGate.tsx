import { ApiRequestError, type User } from "@kagz/shared";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/queries";
import { api } from "@/lib/api";

/**
 * Admin iki faktörlü doğrulama (GAME_DESIGN › Admin paneli ve güven; sözleşme `totp.ts`).
 * Admin paneli, oturum telefondaki 6 haneli kodla doğrulanana kadar açılmaz: kurulum yoksa
 * kurulum ekranı, varsa kod ekranı gösterilir. `User.totp` yoksa (oyuncu ya da sunucuda kapalı)
 * panel doğrudan açılır.
 */
export function AdminTotpGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const totp = me.data?.user?.totp;
  if (!totp || totp.verified) return <>{children}</>;
  return totp.enabled ? <TotpVerifyCard /> : <TotpSetupCard />;
}

/** Admin uçlarının "kod gerekli" hataları: oturum doğrulaması düşmüş ya da hiç kurulmamış. */
export const isTotpRequiredError = (err: unknown) =>
  err instanceof ApiRequestError &&
  (err.code === "totp_required" || err.code === "totp_setup_required");

/** Bir admin isteği "kod gerekli" ile düşerse kullanıcı tazelenir; panel kod ekranına döner. */
export function handleTotpRequired(qc: QueryClient, err: unknown) {
  if (isTotpRequiredError(err)) void qc.invalidateQueries({ queryKey: ["me"] });
}

export function totpErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    switch (err.code) {
      case "invalid_totp":
        return "Kod yanlış ya da kullanılmış. Uygulamadaki güncel kodu gir.";
      case "too_many_attempts":
        return "Çok fazla yanlış deneme. Biraz bekleyip tekrar dene.";
      case "totp_setup_missing":
        return "Kurulum yarıda kalmış. Kurulumu yeniden başlat.";
      case "totp_reset_required":
        return "Kurulum okunamıyor. Sunucu yöneticisinin kurulumunu sıfırlaması gerekiyor.";
      case "totp_already_enabled":
      case "totp_not_enabled":
        return "Doğrulama durumu değişmiş. Ekran yenilendi, tekrar dene.";
    }
  }
  return "Doğrulanamadı. Biraz sonra tekrar dene.";
}

function useTotpCode(kind: "enable" | "verify") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      kind === "enable"
        ? api.adminTotpEnable({ body: { code } })
        : api.adminTotpVerify({ body: { code } }),
    onSuccess: ({ user }: { user: User }) => {
      qc.setQueryData(["me"], { user });
      // Kod istenirken düşen admin sorguları yeniden denenir.
      void qc.invalidateQueries({ predicate: (q) => q.state.status === "error" });
    },
    onError: (err) => {
      if (
        err instanceof ApiRequestError &&
        (err.code === "totp_already_enabled" || err.code === "totp_not_enabled")
      ) {
        void qc.invalidateQueries({ queryKey: ["me"] });
      }
    },
  });
}

function CodeForm({
  label,
  submitLabel,
  pending,
  error,
  onSubmit,
}: {
  label: string;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) onSubmit(code);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {label}
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          aria-describedby={error ? "totp-error" : undefined}
          className="font-display text-xl tracking-[0.4em] tabular-nums"
        />
      </label>
      {!!error && (
        <p id="totp-error" role="alert" className="text-sm text-danger">
          {totpErrorMessage(error)}
        </p>
      )}
      <Button type="submit" disabled={code.length !== 6 || pending}>
        {submitLabel}
      </Button>
    </form>
  );
}

const LOST_PHONE =
  "Telefonunu kaybedersen kurulumu sunucu yöneticisi sıfırlar; sonra yeniden kurarsın.";

/** Kurulu admin: paneli açmak için kod. Doğrulama 12 saat geçerli, çıkışta düşer. */
function TotpVerifyCard() {
  const verify = useTotpCode("verify");
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" aria-hidden /> Admin doğrulaması
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Admin paneline girmek için telefonundaki doğrulama uygulamasında KAGZ Süper Lig için
          görünen 6 haneli kodu gir. Kod bu oturumda 12 saat geçerli kalır.
        </p>
        <CodeForm
          label="6 haneli kod"
          submitLabel="Doğrula"
          pending={verify.isPending}
          error={verify.error}
          onSubmit={(code) => verify.mutate(code)}
        />
        <p className="text-xs text-muted">{LOST_PHONE}</p>
      </CardContent>
    </Card>
  );
}

/** Base32 anahtarı okunur dörtlü gruplara böler. */
export const groupSecret = (secret: string) => secret.match(/.{1,4}/g)?.join(" ") ?? secret;

/** İlk giriş: anahtar uygulamaya eklenir, ilk kodla kurulum tamamlanır. */
function TotpSetupCard() {
  const qc = useQueryClient();
  const setup = useMutation({ mutationFn: () => api.adminTotpSetup() });
  const enable = useTotpCode("enable");
  const [copied, setCopied] = useState(false);
  const info = setup.data;

  const copy = async () => {
    if (!info) return;
    try {
      await navigator.clipboard.writeText(info.secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const restart =
    enable.error instanceof ApiRequestError && enable.error.code === "totp_setup_missing";

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" aria-hidden /> İki faktörlü doğrulamayı kur
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Admin paneli bir kez kurulan iki faktörlü doğrulamayla korunur. Telefonuna Google
          Authenticator, Microsoft Authenticator ya da benzeri bir doğrulama uygulaması kur.
        </p>
        {!info || restart ? (
          <>
            {!!setup.error && (
              <p role="alert" className="text-danger">
                {totpErrorMessage(setup.error)}
              </p>
            )}
            <Button
              onClick={() => {
                enable.reset();
                setCopied(false);
                setup.mutate(undefined, {
                  onError: (err) => {
                    if (err instanceof ApiRequestError && err.code === "totp_already_enabled") {
                      void qc.invalidateQueries({ queryKey: ["me"] });
                    }
                  },
                });
              }}
              disabled={setup.isPending}
            >
              <KeyRound aria-hidden /> Kurulumu başlat
            </Button>
          </>
        ) : (
          <>
            <ol className="flex list-decimal flex-col gap-3 pl-5">
              <li className="flex flex-col gap-2">
                <span>Anahtarı uygulamaya ekle. Telefondaysan doğrudan açabilirsin:</span>
                <a href={info.otpauthUrl} className={buttonVariants({ variant: "outline" })}>
                  <Smartphone aria-hidden /> Uygulamada aç
                </a>
                <span className="text-muted">
                  Ya da uygulamada &quot;anahtarı elle gir&quot; seçip bunu yaz:
                </span>
                <div className="flex items-center gap-2 rounded-md bg-surface-2 p-2">
                  <code
                    aria-label="Kurulum anahtarı"
                    className="min-w-0 flex-1 font-mono text-sm break-all"
                  >
                    {groupSecret(info.secret)}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={copied ? "Kopyalandı" : "Anahtarı kopyala"}
                    onClick={() => void copy()}
                  >
                    {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  </Button>
                </div>
                <span className="text-xs text-muted">
                  Anahtarı kimseyle paylaşma; bu ekrandan çıkınca bir daha gösterilmez.
                </span>
              </li>
              <li>
                <CodeForm
                  label="Uygulamanın gösterdiği 6 haneli kod"
                  submitLabel="Kurulumu tamamla"
                  pending={enable.isPending}
                  error={enable.error}
                  onSubmit={(code) => enable.mutate(code)}
                />
              </li>
            </ol>
          </>
        )}
        <p className="text-xs text-muted">{LOST_PHONE}</p>
      </CardContent>
    </Card>
  );
}
