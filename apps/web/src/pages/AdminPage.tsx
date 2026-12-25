import { Link, useSearchParams } from "react-router";
import { AnnouncementCard } from "@/features/admin/AnnouncementCard";
import { BugReportsCard } from "@/features/admin/BugReports";
import { BotClubsAdmin } from "@/features/admin/BotClubsAdmin";
import { ClubTrashCard } from "@/features/admin/ClubTrash";
import { CommentatorAdmin } from "@/features/admin/CommentatorAdmin";
import { MatchdaySpeedAdmin } from "@/features/admin/MatchdaySpeedAdmin";
import { FixturesAdmin } from "@/features/admin/FixturesAdmin";
import { GroupInviteCard } from "@/features/admin/GroupInviteCard";
import { InviteCard } from "@/features/admin/InviteCard";
import { LeagueAdmin } from "@/features/admin/LeagueAdmin";
import { MatchFixingAdmin } from "@/features/admin/MatchFixingAdmin";
import { TransferWindowAdmin } from "@/features/admin/TransferWindowAdmin";
import { PlayersAdmin } from "@/features/admin/PlayersAdmin";
import { SettingsAdmin } from "@/features/admin/SettingsAdmin";
import { AdminTotpGate } from "@/features/admin/TotpGate";
import { useMe } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ComingSoon, PageTitle, Placeholder } from "./common";

const TABS = [
  { key: "league", label: "Lig" },
  { key: "matches", label: "Maçlar" },
  { key: "players", label: "Düzeltme" },
  { key: "settings", label: "Ayarlar" },
  { key: "commentator", label: "Spiker" },
  { key: "invite", label: "Davet" },
  { key: "news", label: "Duyuru" },
  { key: "fixing", label: "Şike" },
  { key: "bugs", label: "Hatalar" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/**
 * Temel admin paneli (GAME_DESIGN > Admin paneli ve güven). Her işlem sunucuda `audit_log`a
 * yazılır ve herkese açık işlem kaydında görünür. Seçili sekme adreste (`?tab=`).
 */
export function AdminPage() {
  const me = useMe();
  const isAdmin = me.data?.user?.role === "admin";
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.key === params.get("tab"))?.key ?? "league";

  if (!isAdmin) {
    return (
      <>
        <PageTitle>Admin</PageTitle>
        <Placeholder phase="Yetki yok">Bu sayfa yalnızca lig yöneticileri içindir.</Placeholder>
      </>
    );
  }

  return (
    <AdminTotpGate>
      <AdminPanel
        tab={tab}
        setTab={(t) => setParams(t === "league" ? {} : { tab: t }, { replace: true })}
      />
    </AdminTotpGate>
  );
}

function AdminPanel({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Admin</PageTitle>
      <p className="text-sm text-muted">
        Buradaki her işlem{" "}
        <Link to="/log" className="text-home underline">
          işlem kaydına
        </Link>{" "}
        düşer ve tüm lig üyeleri görür.
      </p>
      <div
        role="tablist"
        aria-label="Admin"
        className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1 sm:grid-cols-9"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "min-h-11 rounded-md px-1 text-xs font-medium sm:text-sm",
              tab === t.key ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "league" && (
        <>
          <LeagueAdmin />
          <TransferWindowAdmin />
          <BotClubsAdmin />
          {isFeatureReady("clubTrash") && <ClubTrashCard />}
        </>
      )}
      {tab === "matches" && (
        <>
          <MatchdaySpeedAdmin />
          <FixturesAdmin />
        </>
      )}
      {tab === "players" && <PlayersAdmin />}
      {tab === "fixing" && <MatchFixingAdmin />}
      {tab === "bugs" && <BugReportsCard />}
      {tab === "settings" && <SettingsAdmin />}
      {tab === "commentator" && <CommentatorAdmin />}
      {tab === "invite" && (
        <>
          {isFeatureReady("groupInvite") ? (
            <GroupInviteCard />
          ) : (
            <ComingSoon feature="groupInvite" />
          )}
          <InviteCard />
        </>
      )}
      {tab === "news" &&
        (isFeatureReady("announcements") ? (
          <AnnouncementCard />
        ) : (
          <ComingSoon feature="announcements" />
        ))}
    </div>
  );
}
