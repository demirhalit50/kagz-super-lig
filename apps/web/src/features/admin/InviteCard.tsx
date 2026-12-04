import { ApiRequestError, type CreatedInvite, type InviteRole } from "@kagz/shared";
import { Check, Copy, Link2, Mail, Share2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useClubs, useCreateInvite } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";

export function inviteUrl(token: string, origin = window.location.origin): string {
  return `${origin}/invite/${token}`;
}

export function createInviteErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "display_name_required") {
      return "Bu e-posta kayıtlı değil. Yeni üye için ad da yaz.";
    }
    if (err.code === "club_not_available") return "Bu kulübün artık bir sahibi var.";
    if (err.code === "club_reserved") {
      return "Bu kulüp için bekleyen başka bir davet var. O bağlantı kullanılınca ya da süresi dolunca yeniden dene.";
    }
    if (err.code === "user_has_club") {
      return "Bu kişinin zaten bir kulübü var; kulüpsüz menajer daveti gönder.";
    }
    if (err.code === "user_is_admin") return "Bu kişi yönetici; misafir yapılamaz.";
    if (err.code === "guest_no_club") return "Misafire kulüp verilemez.";
    if (err.status === 404) return "Kulüp bulunamadı.";
    if (err.status === 400) return "Geçerli bir e-posta gir (ad 2–40 karakter).";
    if (err.status === 403) return "Bu işlem için yönetici olmalısın.";
  }
  return "Bağlantı oluşturulamadı. Biraz sonra tekrar dene.";
}

const expiryFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Admin: tek kullanımlık davet / şifre yenileme bağlantısı üretir.
 * Kayıtlı e-posta → şifre yenileme, kayıtsız → yeni hesap. Bağlantı WhatsApp/Discord'dan iletilir;
 * istenirse sunucu e-postayla da gönderir (GAME_DESIGN › Teknik notlar › E-posta).
 */
export function InviteCard() {
  const create = useCreateInvite();
  const clubs = useClubs();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [clubId, setClubId] = useState("");
  const [role, setRole] = useState<InviteRole>("player");
  const [sendEmail, setSendEmail] = useState(false);
  const guest = role === "guest";
  const adminReady = isFeatureReady("adminInvite");
  // Sahipsiz kulüpler (botlar dahil): davetle verilebilir.
  const freeClubs = (clubs.data ?? [])
    .filter((c) => c.ownerName === null)
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setFormError("E-posta gir.");
      return;
    }
    setFormError(null);
    create.mutate({
      email: email.trim(),
      ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      ...(sendEmail ? { sendEmail: true } : {}),
      ...(guest
        ? { role }
        : { ...(role === "admin" ? { role } : {}), ...(clubId ? { clubId } : {}) }),
    });
  };

  const message = formError ?? (create.error ? createInviteErrorMessage(create.error) : null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tek kişilik davet</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Yeni üye için ya da şifresini unutan biri için tek kullanımlık bağlantı oluştur ve kişiye
          WhatsApp ya da Discord'dan ilet.
        </p>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="invite-email" className="text-sm font-medium">
              E-posta
            </label>
            <Input
              id="invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="invite-name" className="text-sm font-medium">
              Ad <span className="font-normal text-muted">(yalnızca yeni üye için)</span>
            </label>
            <Input
              id="invite-name"
              autoComplete="off"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span id="invite-role" className="text-sm font-medium">
              Hesap türü
            </span>
            <div
              role="radiogroup"
              aria-labelledby="invite-role"
              className={cn(
                "grid gap-1 rounded-lg bg-surface-2 p-1",
                adminReady ? "grid-cols-3" : "grid-cols-2",
              )}
            >
              {(
                [
                  ["player", "Menajer"],
                  ["guest", "Misafir"],
                  ...(adminReady ? ([["admin", "Yönetici"]] as const) : []),
                ] as const
              ).map(([r, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={role === r}
                  onClick={() => setRole(r)}
                  className={cn(
                    "min-h-11 rounded-md text-sm font-medium",
                    role === r ? "bg-background shadow-sm" : "text-muted",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {guest && (
              <p className="text-xs text-muted">
                Misafir siteyi gezer, favori takımını seçip iddia oynar; takım yönetemez. Sonradan
                kulüplü menajer davetiyle menajer yapılabilir.
              </p>
            )}
            {role === "admin" && (
              <p className="text-xs text-muted">
                Yönetici admin paneline girer ve tüm admin işlemlerini yapabilir; paneli ilk açışta
                iki faktörlü doğrulamayı kurar. Kayıtlı biriyse rolü yöneticiye çıkar. İstersen
                kulüp de verebilirsin.
              </p>
            )}
          </div>
          {!guest && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="invite-club" className="text-sm font-medium">
                Kulüp <span className="font-normal text-muted">(isteğe bağlı)</span>
              </label>
              <select
                id="invite-club"
                value={clubId}
                onChange={(e) => setClubId(e.target.value)}
                aria-describedby="invite-club-hint"
                className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
              >
                <option value="">Kulüp verme (kendisi kurar)</option>
                {freeClubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.shortName})
                  </option>
                ))}
              </select>
              <p id="invite-club-hint" className="text-xs text-muted">
                {freeClubs.length === 0 && clubs.isSuccess
                  ? "Sahipsiz kulüp yok."
                  : clubId
                    ? "Kişi şifresini belirleyince bu kulübün sahibi olur; kulüp bot olmaktan çıkar."
                    : "Kulüp seçmezsen kişi şifresini belirleyince kendi kulübünü kurar (ad, renk, forma)."}
              </p>
            </div>
          )}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="size-5 accent-primary"
            />
            <span>
              E-postayla da gönder
              <span className="block text-xs text-muted">
                Bağlantı yine burada görünür; e-posta gitmezse elle iletebilirsin.
              </span>
            </span>
          </label>
          {message && (
            <p
              role="alert"
              className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
            >
              {message}
            </p>
          )}
          <Button type="submit" disabled={create.isPending} className="self-start">
            <Link2 /> {create.isPending ? "Oluşturuluyor…" : "Davet bağlantısı oluştur"}
          </Button>
        </form>

        {create.data && <CreatedLink invite={create.data} />}
      </CardContent>
    </Card>
  );
}

function CreatedLink({ invite }: { invite: CreatedInvite }) {
  const url = inviteUrl(invite.token);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const share = () => {
    void navigator
      .share({ title: "KAGZ Süper Lig", text: "KAGZ Süper Lig şifre bağlantın:", url })
      .catch(() => undefined);
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-surface-2/50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={invite.kind === "new" ? "success" : "warning"}>
          {invite.kind === "new" ? "Yeni hesap" : "Şifre yenileme"}
        </Badge>
        {invite.role === "guest" && <Badge variant="outline">Misafir</Badge>}
        {invite.role === "admin" && <Badge variant="outline">Yönetici</Badge>}
        <span className="font-medium">{invite.displayName}</span>
        <span className="break-all text-muted">{invite.email}</span>
      </div>
      {invite.emailed !== undefined && (
        <p
          role="status"
          className={cn(
            "flex items-center gap-2 text-sm",
            invite.emailed ? "text-success" : "text-warning",
          )}
        >
          <Mail className="size-4 shrink-0" aria-hidden />
          {invite.emailed
            ? "Bağlantı e-postayla gönderildi."
            : "E-posta gönderilemedi (e-posta kapalı ya da hata). Bağlantıyı elle ilet."}
        </p>
      )}
      {invite.club && (
        <p className="text-sm">
          Kulüp: <span className="font-semibold">{invite.club.name}</span> ({invite.club.shortName})
        </p>
      )}
      <label htmlFor="invite-url" className="sr-only">
        Bağlantı
      </label>
      <Input
        id="invite-url"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="font-mono text-xs"
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />} {copied ? "Kopyalandı" : "Kopyala"}
        </Button>
        {canShare && (
          <Button type="button" variant="secondary" onClick={share}>
            <Share2 /> Paylaş
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Tek kullanımlık. Son geçerlilik: {expiryFormat.format(new Date(invite.expiresAt))}
      </p>
    </div>
  );
}
