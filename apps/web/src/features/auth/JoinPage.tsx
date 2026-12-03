import { ApiRequestError, PASSWORD_MIN } from "@kagz/shared";
import { UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useGroupInvite, useJoinGroupInvite } from "@/hooks/queries";
import { AuthLayout, authCardClass, FormError } from "./AuthLayout";
import { PasswordInput } from "./PasswordInput";

/** Grup bağlantısı hatasını Türkçe mesaja çevirir; bağlantı artık kullanılamıyorsa `dead` true. */
export function joinErrorMessage(err: unknown): { text: string; dead: boolean } {
  if (err instanceof ApiRequestError) {
    if (err.status === 404) {
      return {
        text: "Bu bağlantı geçersiz ya da iptal edilmiş. Lig yöneticisinden yeni bir bağlantı iste.",
        dead: true,
      };
    }
    if (err.status === 410) {
      return {
        text: "Bu bağlantının süresi dolmuş. Lig yöneticisinden yeni bir bağlantı iste.",
        dead: true,
      };
    }
    if (err.code === "email_taken") {
      return {
        text: "Bu e-postayla zaten bir hesap var. Giriş yap; şifreni unuttuysan lig yöneticisinden şifre bağlantısı iste.",
        dead: false,
      };
    }
    if (err.status === 400) {
      return {
        text: `E-postayı, adı (2–40 karakter) ve şifreyi (en az ${PASSWORD_MIN} karakter) kontrol et.`,
        dead: false,
      };
    }
  }
  return { text: "Sunucuya ulaşılamadı. Biraz sonra tekrar dene.", dead: false };
}

/** Grup davet bağlantısıyla üye olma (GAME_DESIGN › Grup davet bağlantısı). */
export function JoinPage() {
  const { token = "" } = useParams();
  const invite = useGroupInvite(token);
  const join = useJoinGroupInvite(token);
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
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

  const joinError = join.error ? joinErrorMessage(join.error) : null;
  const deadError = invite.error
    ? joinErrorMessage(invite.error)
    : joinError?.dead
      ? joinError
      : null;

  if (deadError || !invite.data) {
    const { text, dead } = deadError ?? joinErrorMessage(invite.error);
    return (
      <AuthLayout subtitle="Lige katıl">
        <div className={authCardClass}>
          <FormError id="join-error">{text}</FormError>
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

  const guest = invite.data.role === "guest";

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || displayName.trim().length < 2) {
      setFormError("E-postanı ve adını (en az 2 karakter) yaz.");
      return;
    }
    if (password.length < PASSWORD_MIN) {
      setFormError(`Şifre en az ${PASSWORD_MIN} karakter olmalı.`);
      return;
    }
    if (password !== repeat) {
      setFormError("Şifreler aynı değil.");
      return;
    }
    setFormError(null);
    join.mutate(
      { email: email.trim(), displayName: displayName.trim(), password },
      {
        onSuccess: ({ user }) =>
          navigate(user.role === "player" && !user.clubId ? "/create-club" : "/", {
            replace: true,
          }),
      },
    );
  };

  const message = formError ?? joinError?.text ?? null;
  const invalid = message ? true : undefined;

  return (
    <AuthLayout
      subtitle="Lige katılmak için hesabını aç."
      footer={
        <p className="mt-4 text-center text-sm text-muted">
          Zaten hesabın var mı?{" "}
          <Link to="/login" className="text-home underline">
            Giriş yap
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} noValidate className={authCardClass}>
        <p className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
          {guest ? (
            <>
              Lige <span className="font-semibold">misafir</span> olarak katılıyorsun: maçları
              izler, favori takımını seçer ve iddia oynarsın. Takım yönetemezsin.
            </>
          ) : (
            <>
              Lige <span className="font-semibold">menajer</span> olarak katılıyorsun: hesabını
              açınca kendi kulübünü kuracaksın.
            </>
          )}
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="join-email" className="text-sm font-medium">
            E-posta
          </label>
          <Input
            id="join-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={invalid}
          />
          <p className="text-xs text-muted">Giriş yaparken bunu kullanacaksın.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="join-name" className="text-sm font-medium">
            Adın
          </label>
          <Input
            id="join-name"
            autoComplete="nickname"
            maxLength={40}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            aria-invalid={invalid}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="join-password" className="text-sm font-medium">
            Şifre
          </label>
          <PasswordInput
            id="join-password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            visible={visible}
            onToggle={() => setVisible((v) => !v)}
            aria-invalid={invalid}
            aria-describedby="join-password-hint"
          />
          <p id="join-password-hint" className="text-xs text-muted">
            En az {PASSWORD_MIN} karakter.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="join-repeat" className="text-sm font-medium">
            Şifre tekrar
          </label>
          <PasswordInput
            id="join-repeat"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            visible={visible}
            aria-invalid={invalid}
          />
        </div>

        {message && <FormError id="join-error">{message}</FormError>}

        <Button type="submit" disabled={join.isPending} className="w-full">
          <UserPlus /> {join.isPending ? "Hesap açılıyor…" : "Hesabımı aç"}
        </Button>
      </form>
    </AuthLayout>
  );
}
