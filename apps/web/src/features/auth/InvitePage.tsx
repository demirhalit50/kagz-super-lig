import { ApiRequestError, PASSWORD_MIN } from "@kagz/shared";
import { KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAcceptInvite, useInvite } from "@/hooks/queries";
import { AuthLayout, authCardClass, FormError } from "./AuthLayout";
import { PasswordInput } from "./PasswordInput";

/** Bağlantı hatasını Türkçe mesaja çevirir; bağlantı artık kullanılamıyorsa `dead` true. */
export function inviteErrorMessage(err: unknown): { text: string; dead: boolean } {
  if (err instanceof ApiRequestError) {
    if (err.status === 404) {
      return {
        text: "Bu bağlantı geçersiz ya da daha önce kullanılmış. Lig yöneticisinden yeni bir bağlantı iste.",
        dead: true,
      };
    }
    if (err.status === 410) {
      return {
        text: "Bu bağlantının süresi dolmuş. Lig yöneticisinden yeni bir bağlantı iste.",
        dead: true,
      };
    }
    if (err.code === "club_not_available" || err.code === "user_has_club") {
      return {
        text:
          err.code === "user_has_club"
            ? "Zaten bir kulübün var; bu bağlantıdaki kulüp verilemedi. Lig yöneticisinden yeni bir bağlantı iste."
            : "Bu bağlantıdaki kulübün artık bir sahibi var. Lig yöneticisinden yeni bir bağlantı iste.",
        dead: true,
      };
    }
    if (err.status === 400) {
      return { text: `Şifre en az ${PASSWORD_MIN} karakter olmalı.`, dead: false };
    }
  }
  return { text: "Sunucuya ulaşılamadı. Biraz sonra tekrar dene.", dead: false };
}

/** Admin'in verdiği tek kullanımlık bağlantıyla hesap açma ya da şifre yenileme. */
export function InvitePage() {
  const { token = "" } = useParams();
  const invite = useInvite(token);
  const accept = useAcceptInvite(token);
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [visible, setVisible] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (invite.isPending) {
    return (
      <AuthLayout subtitle="Bağlantı kontrol ediliyor…">
        <div className={authCardClass} aria-busy="true">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </AuthLayout>
    );
  }

  const acceptError = accept.error ? inviteErrorMessage(accept.error) : null;
  const deadError = invite.error
    ? inviteErrorMessage(invite.error)
    : acceptError?.dead
      ? acceptError
      : null;

  if (deadError || !invite.data) {
    const { text, dead } = deadError ?? inviteErrorMessage(invite.error);
    return (
      <AuthLayout subtitle="Şifre belirleme">
        <div className={authCardClass}>
          <FormError id="invite-error">{text}</FormError>
          {!dead && (
            <Button type="button" variant="secondary" onClick={() => void invite.refetch()}>
              Tekrar dene
            </Button>
          )}
          <Link
            to="/login"
            className="flex min-h-11 items-center justify-center text-sm text-home underline"
          >
            Giriş ekranına git
          </Link>
        </div>
      </AuthLayout>
    );
  }

  const info = invite.data;
  const isNew = info.kind === "new";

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
    // Kulübü olmayan yeni menajer doğrudan kulüp kurmaya gider.
    accept.mutate(password, {
      onSuccess: ({ user }) =>
        navigate(user.role === "player" && !user.clubId ? "/create-club" : "/", { replace: true }),
    });
  };

  const message = formError ?? acceptError?.text ?? null;
  const invalid = message ? true : undefined;
  const describedBy = message ? "invite-error" : "password-hint";

  return (
    <AuthLayout
      subtitle={isNew ? "Hesabını açmak için şifreni belirle." : "Yeni şifreni belirle."}
      footer={
        <p className="mt-4 text-center text-sm text-muted">
          Bu bağlantı tek kullanımlık. Şifreni kaydettiğinde geçersiz olur.
        </p>
      }
    >
      <form onSubmit={onSubmit} noValidate className={authCardClass}>
        <div>
          <p className="font-semibold">Merhaba {info.displayName}</p>
          <p className="text-sm break-all text-muted">{info.email}</p>
          {info.club && (
            <p className="mt-3 rounded-md border border-home/40 bg-home/10 px-3 py-2 text-sm">
              Şifreni kaydettiğinde <span className="font-semibold">{info.club.name}</span> (
              {info.club.shortName}) kulübünün menajeri olacaksın.
            </p>
          )}
          {info.role === "guest" && (
            <p className="mt-3 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
              Lige <span className="font-semibold">misafir</span> olarak katılıyorsun: maçları
              izler, favori takımını seçer ve başlangıç jetonuyla iddia oynarsın. Takım
              yönetemezsin.
            </p>
          )}
          {/* Şifre yöneticisi yeni şifreyi doğru hesaba kaydetsin diye. */}
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={info.email}
            readOnly
            hidden
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-password" className="text-sm font-medium">
            {isNew ? "Şifre" : "Yeni şifre"}
          </label>
          <PasswordInput
            id="new-password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            visible={visible}
            onToggle={() => setVisible((v) => !v)}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
          <p id="password-hint" className="text-xs text-muted">
            En az {PASSWORD_MIN} karakter.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="repeat-password" className="text-sm font-medium">
            Şifre tekrar
          </label>
          <PasswordInput
            id="repeat-password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            visible={visible}
            aria-invalid={invalid}
            aria-describedby={message ? "invite-error" : undefined}
          />
        </div>

        {message && <FormError id="invite-error">{message}</FormError>}

        <Button type="submit" disabled={accept.isPending} className="w-full">
          <KeyRound /> {accept.isPending ? "Kaydediliyor…" : "Şifremi kaydet"}
        </Button>
      </form>
    </AuthLayout>
  );
}
