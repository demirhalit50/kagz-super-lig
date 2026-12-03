import type { CreatedGroupInvite, GroupInvite, GroupInviteRole } from "@kagz/shared";
import { Check, Copy, Share2, Users, X } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCreateGroupInvite, useGroupInvites, useRevokeGroupInvite } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ActionSheet } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

export function groupInviteUrl(token: string, origin = window.location.origin): string {
  return `${origin}/join/${token}`;
}

const ROLE_LABELS: Record<GroupInviteRole, string> = { player: "Menajer", guest: "Misafir" };

const timeFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Grup davet bağlantısı (GAME_DESIGN › Grup davet bağlantısı): tek bağlantı, süresi dolana kadar
 * açan herkes kendi e-postası ve şifresiyle üye olur. Admin istediği an iptal eder.
 */
export function GroupInviteCard() {
  const create = useCreateGroupInvite();
  const list = useGroupInvites();
  const [role, setRole] = useState<GroupInviteRole>("player");
  const [revoking, setRevoking] = useState<GroupInvite | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Grup bağlantısı</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <p className="text-muted">
          Tek bir bağlantı oluştur ve WhatsApp grubuna at. Süresi dolana kadar (12 saat) bağlantıyı
          açan herkes kendi e-postası, adı ve şifresiyle üye olur. Bağlantıyı gören herkes
          katılabilir; işin bitince iptal et.
        </p>
        <div className="flex flex-col gap-1.5">
          <span id="group-role" className="font-medium">
            Katılan kişi
          </span>
          <div
            role="radiogroup"
            aria-labelledby="group-role"
            className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1"
          >
            {(["player", "guest"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => setRole(r)}
                className={cn(
                  "min-h-11 rounded-md font-medium",
                  role === r ? "bg-background shadow-sm" : "text-muted",
                )}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            {role === "player"
              ? "Menajer, üye olunca kendi kulübünü kurar (ad, renk, forma)."
              : "Misafir siteyi gezer, favori takımını seçip iddia oynar; takım yönetemez."}
          </p>
        </div>
        {create.error && (
          <p role="alert" className="text-danger">
            {adminErrorMessage(create.error)}
          </p>
        )}
        <Button
          type="button"
          className="self-start"
          disabled={create.isPending}
          onClick={() => create.mutate(role)}
        >
          <Users /> {create.isPending ? "Oluşturuluyor…" : "Grup bağlantısı oluştur"}
        </Button>
        {create.data && <CreatedGroupLink invite={create.data} />}

        <section aria-labelledby="group-active" className="flex flex-col gap-2">
          <h3 id="group-active" className="font-semibold">
            Açık bağlantılar
          </h3>
          {list.isSuccess && list.data.length === 0 && (
            <p className="text-muted">Açık grup bağlantısı yok.</p>
          )}
          <ul className="flex flex-col gap-2">
            {(list.data ?? []).map((g) => (
              <li
                key={g.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2"
              >
                <Badge variant="outline">{ROLE_LABELS[g.role]}</Badge>
                <span className="min-w-0 flex-1">
                  {g.joinedCount} kişi katıldı · son: {timeFormat.format(new Date(g.expiresAt))}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setRevoking(g)}
                >
                  <X /> İptal et
                </Button>
              </li>
            ))}
          </ul>
        </section>
      </CardContent>
      {revoking && <RevokeSheet invite={revoking} onClose={() => setRevoking(null)} />}
    </Card>
  );
}

function RevokeSheet({ invite, onClose }: { invite: GroupInvite; onClose: () => void }) {
  const revoke = useRevokeGroupInvite();
  return (
    <ActionSheet
      title="Grup bağlantısını iptal et"
      submitLabel="İptal et"
      submitting={revoke.isPending}
      error={adminErrorMessage(revoke.error)}
      onSubmit={() => revoke.mutate(invite.id, { onSuccess: onClose })}
      onClose={onClose}
    >
      <p className="text-sm">
        {ROLE_LABELS[invite.role]} bağlantısı, {invite.joinedCount} kişi katıldı. İptal edilince
        bağlantıyı açan kimse üye olamaz; katılmış olanların hesapları kalır.
      </p>
    </ActionSheet>
  );
}

function CreatedGroupLink({ invite }: { invite: CreatedGroupInvite }) {
  const url = groupInviteUrl(invite.token);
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
      .share({ title: "KAGZ Süper Lig", text: "KAGZ Süper Lig'e katıl:", url })
      .catch(() => undefined);
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-surface-2/50 p-3">
      <label htmlFor="group-url" className="sr-only">
        Grup bağlantısı
      </label>
      <Input
        id="group-url"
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
        Son geçerlilik: {timeFormat.format(new Date(invite.expiresAt))}. Kod bir daha gösterilmez;
        kaybedersen yenisini oluştur.
      </p>
    </div>
  );
}
