import { ReturnToMatch } from "@/features/match/ReturnToMatch";
import {
  CalendarDays,
  CircleHelp,
  Gavel,
  Home,
  LayoutGrid,
  LogOut,
  Shield,
  ShoppingBag,
  Ticket,
  Users,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { LogoHorizontal } from "@/components/brand/Logo";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { PageBoundary } from "@/components/layout/PageBoundary";
import { PageTransition } from "@/components/layout/PageTransition";
import { Badge } from "@/components/ui/badge";
import { useClubs, useLogout, useMe } from "@/hooks/queries";
import { API_MODE } from "@/lib/api";
import { isFeatureReady, type FeatureKey } from "@/lib/features";
import { useIosViewportPin } from "@/lib/ios-viewport";
import { cn } from "@/lib/utils";
import { useVoice, VoiceProvider } from "@/features/voice/VoiceProvider";
import { HowToPlayAutoOpen } from "@/features/how-to-play/HowToPlay";
import { VoiceBar, VoiceHeaderLink } from "@/features/voice/VoiceUi";
import { BettingHeaderLink } from "@/features/betting/BettingUi";
import { ClubBadge } from "@/components/ClubBadge";
import { InboxHeaderLink } from "@/features/inbox/InboxUi";
import { soundEngine } from "@/lib/audio/engine";
import { SoundButton } from "@/features/audio/SoundButton";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  adminOnly?: boolean;
  /** Misafir menüsünde görünmez (kulüp ister). */
  clubOnly?: boolean;
  /** Yalnızca misafir menüsünde. */
  guestOnly?: boolean;
  /** Sunucusu hazır değilse yanında "Yakında" görünür (lib/features.ts). */
  feature?: FeatureKey;
}

const NAV: NavItem[] = [
  { to: "/", label: "Ana sayfa", icon: <Home /> },
  { to: "/club", label: "Kulübüm", icon: <Users />, clubOnly: true },
  { to: "/tactic", label: "Taktik", icon: <LayoutGrid />, clubOnly: true },
  { to: "/fixtures", label: "Fikstür", icon: <CalendarDays /> },
  { to: "/auction", label: "Transfer", icon: <Gavel />, clubOnly: true },
  { to: "/betting", label: "İddia", icon: <Ticket />, guestOnly: true, feature: "betting" },
  {
    to: "/market",
    label: "Kara market",
    icon: <ShoppingBag />,
    guestOnly: true,
    feature: "market",
  },
  { to: "/admin", label: "Admin", icon: <Shield />, adminOnly: true },
];

/**
 * Uygulama iskeleti. Mobil (varsayılan): üstte başlık, altta sabit sekme çubuğu.
 * Masaüstü (md+): solda yan menü.
 */
export function AppShell() {
  return (
    <VoiceProvider>
      <Shell />
    </VoiceProvider>
  );
}

function Shell() {
  const { data } = useMe();
  const voice = useVoice();
  useIosViewportPin();
  const isAdmin = data?.user?.role === "admin";
  const isGuest = data?.user?.role === "guest";
  const items = NAV.filter(
    (i) => (!i.adminOnly || isAdmin) && (isGuest ? !i.clubOnly : !i.guestOnly),
  );
  // Sayfa tepesindeki soluk ışık ve başlık çizgisi kulübün renginde (index.css › .club-glow).
  const clubId = data?.user?.clubId;
  const club = useClubs().data?.find((c) => c.id === clubId);
  const clubColor = club?.primaryColor;

  return (
    <div
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('a[href],button:enabled,[role="tab"]')
        )
          soundEngine().tap();
      }}
      className="min-h-dvh md:grid md:grid-cols-[220px_1fr]"
      // Ses şeridi açıkken alttaki sabit çubuklar (teklif çubuğu) onun üstüne çıksın diye yüksekliği.
      style={
        {
          ...(voice.status !== "idle" && voice.room
            ? { "--voice-bar": "3.75rem", "--voice-bar-md": "4.75rem" }
            : null),
          ...(clubColor ? { "--club-color": clubColor } : null),
        } as CSSProperties
      }
    >
      {/* Masaüstü yan menü */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 border-r border-border bg-surface p-3 md:flex">
        <Brand />
        {club && (
          <Link to="/club" className="manager-club">
            <ClubBadge club={club} size="sm" />
            <span>
              <small>KULÜBÜM</small>
              <strong>{club.name}</strong>
            </span>
          </Link>
        )}
        <nav className="app-menu mt-4 flex flex-col gap-1" aria-label="Ana menü">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-muted [&_svg]:size-5",
                  isActive ? "bg-surface-2 text-foreground" : "hover:bg-surface-2/60",
                )
              }
            >
              {item.icon}
              {item.label}
              {item.feature && !isFeatureReady(item.feature) && <SoonBadge />}
            </NavLink>
          ))}
        </nav>
        {/* Kısayollar ayrı satırda ve sarılır: sayısı artınca çıkış düğmesi menünün dışına taşmaz. */}
        <div className="mt-auto flex flex-col gap-1 px-2 text-xs text-muted">
          <span className="flex flex-wrap">
            {isFeatureReady("betting") && <BettingHeaderLink />}
            {isFeatureReady("voice") && <VoiceHeaderLink />}
            {data?.user && <InboxHeaderLink />}
            <SoundButton />
            <HelpLink />
          </span>
          <div className="flex items-center justify-between gap-2 border-t border-border pt-1">
            <Link
              to="/profile"
              title="Hesabım"
              className="flex min-h-11 min-w-0 flex-1 items-center truncate rounded-md hover:text-foreground"
            >
              <span className="truncate">{data?.user?.displayName}</span>
            </Link>
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* min-w-0: içerideki yana kayan satırlar (formasyon seçimi gibi) sayfayı genişletmesin. */}
      <div className="club-glow flex min-h-dvh min-w-0 flex-col">
        {/* Mobil üst başlık: en çok dört simge; ses, yardım ve çıkış hesap menüsünde. */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-1 border-b border-border bg-background/90 pr-1 pl-3 backdrop-blur md:hidden">
          <Brand compact />
          <span className="flex">
            {isFeatureReady("betting") && <BettingHeaderLink />}
            {isFeatureReady("voice") && <VoiceHeaderLink />}
            {data?.user && <InboxHeaderLink />}
            <AccountMenu displayName={data?.user?.displayName} />
          </span>
        </header>

        <main
          className={cn(
            "mx-auto w-full max-w-5xl flex-1 px-4 pt-4 md:px-8 md:pt-8 xl:max-w-6xl",
            voice.status === "idle" ? "pb-24 md:pb-8" : "pb-44 md:pb-28",
          )}
        >
          {data?.user && <ReturnToMatch key={data.user.id} />}
          <PageTransition>
            <PageBoundary>
              <Outlet />
            </PageBoundary>
          </PageTransition>
        </main>
        <VoiceBar />
        <HowToPlayAutoOpen />

        {/* Mobil alt sekme çubuğu */}
        <nav
          className="app-menu pb-safe vv-pin fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface md:hidden"
          aria-label="Alt menü"
        >
          <ul className="flex">
            {items.map((item) => (
              <li key={item.to} className="flex-1">
                <NavLink
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] [&_svg]:size-5",
                      isActive ? "text-home" : "text-muted",
                    )
                  }
                >
                  {item.icon}
                  {item.label}
                  {item.feature && !isFeatureReady(item.feature) && <SoonBadge />}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}

function SoonBadge() {
  return (
    <Badge variant="outline" className="px-1 py-0 text-[11px] leading-4">
      Yakında
    </Badge>
  );
}

function HelpLink() {
  return (
    <Link
      to="/how-to-play"
      aria-label="Nasıl oynanır"
      title="Nasıl oynanır"
      className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
    >
      <CircleHelp className="size-5" />
    </Link>
  );
}

function LogoutButton() {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => logout.mutate(undefined, { onSettled: () => navigate("/login") })}
      disabled={logout.isPending}
      aria-label="Çıkış yap"
      title="Çıkış yap"
      className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-50"
    >
      <LogOut className="size-5" />
    </button>
  );
}

/**
 * Marka. `compact` (telefon başlığı): sağdaki simgeler (iddia, sesli oda, mesajlar, hesap) sığsın
 * diye dar ekranda yalnızca amblem; geniş telefonda yazı da görünür.
 */
function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-x-2 px-1", !compact && "flex-wrap")}>
      <Link
        to="/"
        aria-label="KAGZ Süper Lig, ana sayfa"
        className="flex min-h-11 min-w-11 items-center"
      >
        <LogoHorizontal wordmarkClassName={compact ? "hidden min-[460px]:inline" : undefined} />
      </Link>
      {API_MODE === "mock" && (
        <Badge variant="warning" title="Sahte API (MSW) kullanılıyor">
          mock
        </Badge>
      )}
    </div>
  );
}
