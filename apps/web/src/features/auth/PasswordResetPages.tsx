import { ApiRequestError, PASSWORD_MIN } from "@kagz/shared";
import { KeyRound, Mail } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePasswordReset, useRequestPasswordReset, useResetPassword } from "@/hooks/queries";
import { AuthLayout, authCardClass, FormError } from "./AuthLayout";
import { PasswordInput } from "./PasswordInput";

/**
 * "Şifremi unuttum" (GAME_DESIGN › Teknik notlar › E-posta): e-posta formu ve e-postadaki
 * bağlantının açtığı yeni şifre sayfası. Kayıtlı olmayan e-postada da aynı cevap gösterilir.
 */

const LOGIN_LINK_CLASS = "flex min-h-11 items-center justify-center text-sm text-home underline";

function BackToLogin({ children = "Giriş ekranına dön" }: { children?: ReactNode }) {
  return (
    <Link to="/login" className={LOGIN_LINK_CLASS}>
      {children}
    </Link>
  );
}

export function requestErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "email_disabled") {
      return "E-posta gönderimi şu an kapalı. Lig yöneticisinden şifre yenileme bağlantısı iste.";
    }
    if (err.status === 429) return "Çok sık denedin. Biraz bekleyip tekrar dene.";
    if (err.status === 400) return "Geçerli bir e-posta adresi yaz.";
  }
  return "Sunucuya ulaşılamadı. Biraz sonra tekrar dene.";
}

export function ForgotPasswordPage() {
  const request = useRequestPasswordReset();
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  if (request.isSuccess) {
    return (
      <AuthLayout subtitle="Şifremi unuttum">
        <div className={authCardClass}>
          <p role="status" className="text-sm">
            Bu adres ligde kayıtlıysa <span className="font-semibold break-all">{email}</span>{" "}
            adresine şifre yenileme bağlantısı gönderdik. Gelen kutunu ve spam klasörünü kontrol et.
            Bağlantı tek kullanımlık ve kısa süre geçerli.
          </p>
          <BackToLogin />
        </div>
      </AuthLayout>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setFormError("E-posta adresini yaz.");
      return;
    }
    setFormError(null);
    request.mutate(email.trim());
  };
  const message = formError ?? (request.error ? requestErrorMessage(request.error) : null);

  return (
    <AuthLayout
      subtitle="Şifreni mi unuttun? E-postana yenileme bağlantısı gönderelim."
      footer={<BackToLogin />}
    >
      <form onSubmit={onSubmit} noValidate className={authCardClass}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reset-email" className="text-sm font-medium">
            E-posta
          </label>
          <Input
            id="reset-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? "reset-request-error" : undefined}
          />
        </div>
        {message && <FormError id="reset-request-error">{message}</FormError>}
        <Button type="submit" disabled={request.isPending} className="w-full">
          <Mail /> {request.isPending ? "Gönderiliyor…" : "Bağlantı gönder"}
        </Button>
      </form>
    </AuthLayout>
  );
}

/** Bağlantı hatası; bağlantı artık kullanılamıyorsa `dead` true. */
export function resetErrorMessage(err: unknown): { text: string; dead: boolean } {
  if (err instanceof ApiRequestError) {
    if (err.status === 404) {
      return { text: "Bu bağlantı geçersiz ya da daha önce kullanılmış.", dead: true };
    }
    if (err.status === 410) return { text: "Bu bağlantının süresi dolmuş.", dead: true };
    if (err.status === 400) {
      return { text: `Şifre en az ${PASSWORD_MIN} karakter olmalı.`, dead: false };
    }
  }
  return { text: "Sunucuya ulaşılamadı. Biraz sonra tekrar dene.", dead: false };
}

export function ResetPasswordPage() {
  const { token = "" } = useParams();
  const reset = usePasswordReset(token);
  const save = useResetPassword(token);
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (reset.isPending) {
    return (
      <AuthLayout subtitle="Bağlantı kontrol ediliyor…">
        <div className={authCardClass} aria-busy="true">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </AuthLayout>
    );
  }

  const saveError = save.error ? resetErrorMessage(save.error) : null;
  const dead = reset.error ? resetErrorMessage(reset.error) : saveError?.dead ? saveError : null;
  if (dead || !reset.data) {
    const { text, dead: gone } = dead ?? resetErrorMessage(reset.error);
    return (
      <AuthLayout subtitle="Yeni şifre">
        <div className={authCardClass}>
          <FormError id="reset-error">{text}</FormError>
          {gone ? (
            <Link to="/forgot-password" className={LOGIN_LINK_CLASS}>
              Yeni bağlantı iste
            </Link>
          ) : (
            <Button type="button" variant="secondary" onClick={() => void reset.refetch()}>
              Tekrar dene
            </Button>
          )}
          <BackToLogin />
        </div>
      </AuthLayout>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) {
      setFormError(`Şifre en az ${PASSWORD_MIN} karakter olmalı.`);
      return;
    }
    if (password !== repeat) {
      setFormError("Şifreler aynı değil.");
      return;
    }
    setFormError(null);
    save.mutate(password, { onSuccess: () => navigate("/", { replace: true }) });
  };
  const message = formError ?? saveError?.text ?? null;
  const invalid = message ? true : undefined;

  return (
    <AuthLayout
      subtitle="Yeni şifreni belirle."
      footer={
        <p className="mt-4 text-center text-sm text-muted">
          Şifreni kaydedince diğer cihazlardaki oturumların kapanır.
        </p>
      }
    >
      <form onSubmit={onSubmit} noValidate className={authCardClass}>
        <p className="text-sm break-all text-muted">{reset.data.email}</p>
        {/* Şifre yöneticisi yeni şifreyi doğru hesaba kaydetsin diye. */}
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={reset.data.email}
          readOnly
          hidden
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reset-password" className="text-sm font-medium">
            Yeni şifre
          </label>
          <PasswordInput
            id="reset-password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            visible={visible}
            onToggle={() => setVisible((v) => !v)}
            aria-invalid={invalid}
            aria-describedby={message ? "reset-error" : "reset-hint"}
          />
          <p id="reset-hint" className="text-xs text-muted">
            En az {PASSWORD_MIN} karakter.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reset-repeat" className="text-sm font-medium">
            Şifre tekrar
          </label>
          <PasswordInput
            id="reset-repeat"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            visible={visible}
            aria-invalid={invalid}
            aria-describedby={message ? "reset-error" : undefined}
          />
        </div>
        {message && <FormError id="reset-error">{message}</FormError>}
        <Button type="submit" disabled={save.isPending} className="w-full">
          <KeyRound /> {save.isPending ? "Kaydediliyor…" : "Şifremi kaydet"}
        </Button>
      </form>
    </AuthLayout>
  );
}
