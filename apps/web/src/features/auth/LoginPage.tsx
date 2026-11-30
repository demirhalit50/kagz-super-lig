import { ApiRequestError } from "@kagz/shared";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLogin, useMe } from "@/hooks/queries";
import { API_MODE } from "@/lib/api";
import { safeNext } from "./RequireAuth";

/** Hata nesnesini kullanıcıya gösterilecek Türkçe mesaja çevirir. */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.status === 401) return "E-posta ya da şifre hatalı.";
    if (err.status === 400) return "Geçerli bir e-posta ve en az 8 karakterlik şifre gir.";
    if (err.status === 429) return "Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.";
  }
  return "Sunucuya ulaşılamadı. Biraz sonra tekrar dene.";
}

export function LoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (me.data?.user) return <Navigate to={next} replace />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setFormError("E-posta ve şifreyi doldur.");
      return;
    }
    setFormError(null);
    login.mutate(
      { email: email.trim(), password },
      { onSuccess: () => navigate(next, { replace: true }) },
    );
  };

  const message = formError ?? (login.error ? loginErrorMessage(login.error) : null);
  const invalid = message ? true : undefined;
  const describedBy = message ? "login-error" : undefined;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-center font-display text-2xl font-bold tracking-tight">
          KAGZ <span className="text-home">Süper Lig</span>
        </h1>
        <p className="mb-6 text-center text-sm text-muted">Kulübünü yönetmek için giriş yap.</p>

        <form
          onSubmit={onSubmit}
          noValidate
          className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-sm font-medium">
              E-posta
            </label>
            <Input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={describedBy}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-sm font-medium">
              Şifre
            </label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-12"
                aria-invalid={invalid}
                aria-describedby={describedBy}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted"
              >
                {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </button>
            </div>
          </div>

          {message && (
            <p
              id="login-error"
              role="alert"
              className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
            >
              {message}
            </p>
          )}

          <Button type="submit" disabled={login.isPending} className="w-full">
            <LogIn /> {login.isPending ? "Giriş yapılıyor…" : "Giriş yap"}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-muted">
          Hesabın yok mu ya da şifreni mi unuttun? Lig yöneticisinden davet bağlantısı iste.
        </p>
        {API_MODE === "mock" && (
          <p className="mt-2 text-center text-xs text-muted">
            Mock mod: test hesabı <code>.env.example</code> içindeki SEED_ADMIN bilgileri.
          </p>
        )}
      </div>
    </main>
  );
}
