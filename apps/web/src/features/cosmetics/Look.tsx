import { QueryClientContext } from "@tanstack/react-query";
import { cosmeticById, type ClubLook, type CosmeticItem, type ManagerLook } from "@kagz/shared";
import { Eraser } from "lucide-react";
import { useContext, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { useAdminClearBanner, useClubLooks } from "@/hooks/queries";
import { useClubTroll } from "@/features/trolls/effects";
import { cn } from "@/lib/utils";

/** Renk listesi → CSS arka planı (tek renk düz, fazlası soldan sağa geçiş). */
export function paint(colors: readonly string[]): string | undefined {
  if (colors.length === 0) return undefined;
  if (colors.length === 1) return colors[0];
  return `linear-gradient(90deg, ${colors.join(", ")})`;
}

const itemOf = (id: string | null): CosmeticItem | undefined => (id ? cosmeticById(id) : undefined);

/** Renkli yazı (isim rengi): geçişli renklerde yazı içine boyanır. */
export function nameStyle(look: ManagerLook): CSSProperties | undefined {
  const c = itemOf(look.nameColor)?.colors ?? [];
  if (c.length === 0) return undefined;
  if (c.length === 1) return { color: c[0] };
  return {
    backgroundImage: paint(c),
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
  };
}

/** Avatar ve çerçevesi. */
export function ManagerAvatar({
  look,
  name,
  size = "md",
}: {
  look: ManagerLook;
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  const avatar = itemOf(look.avatar);
  const frame = itemOf(look.frame);
  const dim =
    size === "sm" ? "size-10 text-xl" : size === "md" ? "size-14 text-3xl" : "size-20 text-5xl";
  return (
    <span
      className={cn("inline-flex shrink-0 rounded-full p-[3px]", dim)}
      style={{ background: paint(frame?.colors ?? []) ?? "var(--color-border, #334155)" }}
    >
      <span
        role="img"
        aria-label={avatar ? `${name}: ${avatar.name}` : name}
        className="flex size-full items-center justify-center rounded-full bg-surface-2 font-display font-bold"
        style={avatar ? { background: paint(avatar.colors) } : undefined}
      >
        {avatar ? avatar.emoji : <span className="text-base">{name.slice(0, 1)}</span>}
      </span>
    </span>
  );
}

/** Pankart: tasarım + menajerin yazısı. */
export function Banner({ look }: { look: ManagerLook }) {
  const banner = itemOf(look.banner);
  if (!banner) return null;
  const dark = banner.id !== "banner-cloth";
  return (
    <p
      aria-label="Pankart"
      className={cn(
        "rounded-md px-3 py-2 text-center font-display text-sm font-bold tracking-wide uppercase shadow-inner",
        dark ? "text-white" : "text-neutral-900",
      )}
      style={{ background: paint(banner.colors) }}
    >
      {look.bannerText ?? banner.name}
    </p>
  );
}

/** Menajer kartı: arka plan, avatar, isim rengi, kulüp teması, pankart. */
export function ManagerCard({
  clubLook,
  isAdmin = false,
  children,
}: {
  clubLook: ClubLook;
  isAdmin?: boolean;
  children?: React.ReactNode;
}) {
  const { look, displayName } = clubLook;
  const bg = itemOf(look.background);
  const theme = itemOf(look.clubTheme);
  const [clearing, setClearing] = useState(false);
  return (
    <section
      aria-label="Menajer kartı"
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      {theme && (
        <div
          aria-label={`Kulüp teması: ${theme.name}`}
          className="h-2"
          style={{ background: paint(theme.colors) }}
        />
      )}
      <div
        className={cn("flex items-center gap-3 p-3", bg && "text-white")}
        style={bg ? { background: paint(bg.colors) } : undefined}
      >
        <ManagerAvatar look={look} name={displayName} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs", bg ? "text-white/70" : "text-muted")}>Menajer</p>
          <ManagerName clubId={clubLook.clubId} name={displayName} look={look} />
        </div>
        {children}
      </div>
      {look.banner && (
        <div className="flex items-center gap-1 p-2">
          <div className="min-w-0 flex-1">
            <Banner look={look} />
          </div>
          {isAdmin && look.bannerText && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Pankart yazısını sil"
              onClick={() => setClearing(true)}
            >
              <Eraser />
            </Button>
          )}
        </div>
      )}
      {clearing && <ClearBannerSheet clubLook={clubLook} onClose={() => setClearing(false)} />}
    </section>
  );
}

/** İsim (isim rengiyle); trol lakabı varsa lakap büyük, gerçek ad küçük. */
function ManagerName({ clubId, name, look }: { clubId: string; name: string; look: ManagerLook }) {
  const nick = useClubTroll(clubId, "managerNickname");
  return (
    <>
      <p className="truncate font-display text-lg font-bold" style={nameStyle(look)}>
        {nick?.text ? `“${nick.text}”` : name}
      </p>
      {nick?.text && <p className="truncate text-xs opacity-70">{name}</p>}
    </>
  );
}

function ClearBannerSheet({ clubLook, onClose }: { clubLook: ClubLook; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const clear = useAdminClearBanner();
  return (
    <ActionSheet
      title="Pankart yazısını sil"
      submitLabel="Sil"
      submitting={clear.isPending}
      canSubmit={reason.trim().length >= 5}
      error={clear.error?.message ?? null}
      onClose={onClose}
      onSubmit={() =>
        clear.mutate({ userId: clubLook.userId, reason: reason.trim() }, { onSuccess: onClose })
      }
    >
      <p className="text-sm">
        {clubLook.displayName}: “{clubLook.look.bannerText}”
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (en az 5 karakter)
        <textarea
          className={fieldClass}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </ActionSheet>
  );
}

/** Kulübün görünümü (menajeri yoksa undefined). */
export function useClubLook(clubId: string | undefined): ClubLook | undefined {
  const looks = useClubLooks();
  return clubId ? looks.data?.find((l) => l.clubId === clubId) : undefined;
}

function Decor({ clubId }: { clubId: string }) {
  const look = useClubLook(clubId);
  const decor = itemOf(look?.look.emblemDecor ?? null);
  if (!decor) return null;
  return (
    <span
      role="img"
      aria-label={`Amblem süsü: ${decor.name}`}
      className="pointer-events-none absolute -top-2 -right-2 text-sm leading-none drop-shadow"
    >
      {decor.emoji}
    </span>
  );
}

/** Kulüp rozetinin köşesindeki süs. Sorgu istemcisi yoksa (yalın testler) hiçbir şey çizmez. */
export function EmblemDecor({ clubId }: { clubId: string | undefined }) {
  const qc = useContext(QueryClientContext);
  return qc && clubId ? <Decor clubId={clubId} /> : null;
}
