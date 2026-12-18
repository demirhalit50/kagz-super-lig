import { Suspense, useEffect } from "react";
import { Link, Route, Routes } from "react-router";
import { AppShell } from "@/components/layout/AppShell";
import { LoginPage } from "@/features/auth/LoginPage";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { FeatureGate, PageTitle } from "@/pages/common";
import { HomePage } from "@/pages/HomePage";
import { lazyPage, whenIdle } from "@/lib/lazy-page";

// Giriş ekranı, kabuk ve ana sayfa ilk pakettedir; öbür sayfalar açılınca yüklenir (her biri ayrı
// parça). Parça beklenirken kabuk yerinde kalır (AppShell › Suspense).
const InvitePage = lazyPage(() => import("@/features/auth/InvitePage"), "InvitePage");
const JoinPage = lazyPage(() => import("@/features/auth/JoinPage"), "JoinPage");
const ForgotPasswordPage = lazyPage(
  () => import("@/features/auth/PasswordResetPages"),
  "ForgotPasswordPage",
);
const ResetPasswordPage = lazyPage(
  () => import("@/features/auth/PasswordResetPages"),
  "ResetPasswordPage",
);
const AdminPage = lazyPage(() => import("@/pages/AdminPage"), "AdminPage");
const MatchFixingPage = lazyPage(() => import("@/pages/MatchFixingPage"), "MatchFixingPage");
const AuditLogPage = lazyPage(() => import("@/pages/AuditLogPage"), "AuditLogPage");
const InboxPage = lazyPage(() => import("@/pages/InboxPage"), "InboxPage");
const ClubPage = lazyPage(() => import("@/pages/ClubPage"), "ClubPage");
const ClubIdentityPage = lazyPage(() => import("@/pages/ClubIdentityPage"), "ClubIdentityPage");
const CreateClubPage = lazyPage(() => import("@/pages/CreateClubPage"), "CreateClubPage");
const ClubSongsPage = lazyPage(() => import("@/pages/ClubSongsPage"), "ClubSongsPage");
const CrestPage = lazyPage(() => import("@/pages/CrestPage"), "CrestPage");
const KitPage = lazyPage(() => import("@/pages/KitPage"), "KitPage");
const MascotPage = lazyPage(() => import("@/pages/MascotPage"), "MascotPage");
const FixturesPage = lazyPage(() => import("@/pages/FixturesPage"), "FixturesPage");
const MatchPage = lazyPage(() => import("@/pages/MatchPage"), "MatchPage");
const AuctionPage = lazyPage(() => import("@/pages/AuctionPage"), "AuctionPage");
const FinancePage = lazyPage(() => import("@/pages/FinancePage"), "FinancePage");
const PlayerPage = lazyPage(() => import("@/pages/PlayerPage"), "PlayerPage");
const TradePage = lazyPage(() => import("@/pages/TradePage"), "TradePage");
const FriendliesPage = lazyPage(() => import("@/pages/FriendliesPage"), "FriendliesPage");
const TacticPage = lazyPage(() => import("@/pages/TacticPage"), "TacticPage");
const TrainingPage = lazyPage(() => import("@/pages/TrainingPage"), "TrainingPage");
const CoachPage = lazyPage(() => import("@/pages/CoachPage"), "CoachPage");
const AnalystPage = lazyPage(() => import("@/pages/AnalystPage"), "AnalystPage");
const ScoutPage = lazyPage(() => import("@/pages/ScoutPage"), "ScoutPage");
const YouthPage = lazyPage(() => import("@/pages/YouthPage"), "YouthPage");
const FacilitiesPage = lazyPage(() => import("@/pages/FacilitiesPage"), "FacilitiesPage");
const StadiumDecorPage = lazyPage(() => import("@/pages/StadiumDecorPage"), "StadiumDecorPage");
const GoalOfWeekPage = lazyPage(() => import("@/pages/GoalOfWeekPage"), "GoalOfWeekPage");
const TeamOfWeekPage = lazyPage(() => import("@/pages/TeamOfWeekPage"), "TeamOfWeekPage");
const LeagueRecordsPage = lazyPage(() => import("@/pages/LeagueRecordsPage"), "LeagueRecordsPage");
const AwardsPage = lazyPage(() => import("@/pages/AwardsPage"), "AwardsPage");
const VoicePage = lazyPage(() => import("@/pages/VoicePage"), "VoicePage");
const Goal3DPage = lazyPage(() => import("@/pages/Goal3DPage"), "Goal3DPage");
const MuseumPage = lazyPage(() => import("@/pages/MuseumPage"), "MuseumPage");
const BettingPage = lazyPage(() => import("@/pages/BettingPage"), "BettingPage");
const MarketPage = lazyPage(() => import("@/pages/MarketPage"), "MarketPage");
const NewsPage = lazyPage(() => import("@/pages/NewsPage"), "NewsPage");
const HowToPlayPage = lazyPage(() => import("@/pages/HowToPlayPage"), "HowToPlayPage");
const ProfilePage = lazyPage(() => import("@/pages/ProfilePage"), "ProfilePage");
const ManagerPage = lazyPage(() => import("@/pages/ManagersPage"), "ManagerPage");
const ManagersPage = lazyPage(() => import("@/pages/ManagersPage"), "ManagersPage");
const SeasonGoalPage = lazyPage(() => import("@/pages/SeasonGoalPage"), "SeasonGoalPage");
const TournamentDetailPage = lazyPage(
  () => import("@/pages/TournamentPage"),
  "TournamentDetailPage",
);
const TournamentPage = lazyPage(() => import("@/pages/TournamentPage"), "TournamentPage");

/** Alt çubuktaki sayfalar ve maç ekranı: tarayıcı boştayken önden iner, ilk dokunuş beklemez. */
const preloadMainPages = () =>
  [ClubPage, TacticPage, FixturesPage, AuctionPage, MatchPage].forEach((p) => p.preload());

export function App() {
  useEffect(() => {
    // Testte önden indirme yok: test bitince gelen modül yüklemesi ortamı kirletir.
    if (import.meta.env.MODE === "test") return;
    return whenIdle(preloadMainPages);
  }, []);
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route path="invite/:token" element={<InvitePage />} />
        <Route path="join/:token" element={<JoinPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password/:token" element={<ResetPasswordPage />} />
        <Route
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<HomePage />} />
          <Route path="club" element={<ClubPage />} />
          <Route path="create-club" element={<CreateClubPage />} />
          <Route path="club/identity" element={<ClubIdentityPage />} />
          <Route
            path="club/crest"
            element={
              <FeatureGate feature="crest">
                <CrestPage />
              </FeatureGate>
            }
          />
          <Route
            path="club/songs"
            element={
              <FeatureGate feature="clubSongs">
                <ClubSongsPage />
              </FeatureGate>
            }
          />
          <Route
            path="club/kits"
            element={
              <FeatureGate feature="kits">
                <KitPage />
              </FeatureGate>
            }
          />
          <Route
            path="club/mascot"
            element={
              <FeatureGate feature="mascot">
                <MascotPage />
              </FeatureGate>
            }
          />
          <Route path="clubs/:clubId" element={<ClubPage />} />
          <Route path="auction" element={<AuctionPage />} />
          <Route
            path="trades"
            element={
              <FeatureGate feature="trades">
                <TradePage />
              </FeatureGate>
            }
          />
          <Route
            path="friendlies"
            element={
              <FeatureGate feature="friendlies">
                <FriendliesPage />
              </FeatureGate>
            }
          />
          <Route path="finance" element={<FinancePage />} />
          <Route path="players/:playerId" element={<PlayerPage />} />
          <Route path="tactic" element={<TacticPage />} />
          <Route path="training" element={<TrainingPage />} />
          <Route
            path="coach"
            element={
              <FeatureGate feature="coach">
                <CoachPage />
              </FeatureGate>
            }
          />
          <Route
            path="analyst"
            element={
              <FeatureGate feature="analyst">
                <AnalystPage />
              </FeatureGate>
            }
          />
          <Route
            path="scout"
            element={
              <FeatureGate feature="scout">
                <ScoutPage />
              </FeatureGate>
            }
          />
          <Route
            path="youth"
            element={
              <FeatureGate feature="youth">
                <YouthPage />
              </FeatureGate>
            }
          />
          <Route
            path="clubs/:clubId/youth"
            element={
              <FeatureGate feature="youth">
                <YouthPage />
              </FeatureGate>
            }
          />
          <Route
            path="facilities"
            element={
              <FeatureGate feature="facilities">
                <FacilitiesPage />
              </FeatureGate>
            }
          />
          <Route
            path="facilities/decor"
            element={
              <FeatureGate feature="stadiumDecor">
                <StadiumDecorPage />
              </FeatureGate>
            }
          />
          <Route path="news" element={<NewsPage />} />
          <Route
            path="goal-of-week"
            element={
              <FeatureGate feature="goalOfWeek">
                <GoalOfWeekPage />
              </FeatureGate>
            }
          />
          <Route
            path="records"
            element={
              <FeatureGate feature="leagueRecords">
                <LeagueRecordsPage />
              </FeatureGate>
            }
          />
          <Route
            path="team-of-week"
            element={
              <FeatureGate feature="teamOfWeek">
                <TeamOfWeekPage />
              </FeatureGate>
            }
          />
          <Route
            path="awards"
            element={
              <FeatureGate feature="awards">
                <AwardsPage />
              </FeatureGate>
            }
          />
          <Route
            path="voice"
            element={
              <FeatureGate feature="voice">
                <VoicePage />
              </FeatureGate>
            }
          />
          <Route
            path="clubs/:clubId/facilities"
            element={
              <FeatureGate feature="facilities">
                <FacilitiesPage />
              </FeatureGate>
            }
          />
          <Route
            path="betting"
            element={
              <FeatureGate feature="betting">
                <BettingPage />
              </FeatureGate>
            }
          />
          <Route
            path="market"
            element={
              <FeatureGate feature="market">
                <MarketPage />
              </FeatureGate>
            }
          />
          <Route
            path="museum"
            element={
              <FeatureGate feature="museum">
                <MuseumPage />
              </FeatureGate>
            }
          />
          <Route
            path="clubs/:clubId/museum"
            element={
              <FeatureGate feature="museum">
                <MuseumPage />
              </FeatureGate>
            }
          />
          <Route path="season-goal" element={<SeasonGoalPage />} />
          <Route path="tournament" element={<TournamentPage />} />
          <Route path="tournament/:tournamentId" element={<TournamentDetailPage />} />
          <Route path="managers" element={<ManagersPage />} />
          <Route path="managers/:userId" element={<ManagerPage />} />
          <Route path="fixtures" element={<FixturesPage />} />
          <Route path="matches/:fixtureId" element={<MatchPage />} />
          <Route path="matches/:fixtureId/3d" element={<Goal3DPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="admin/match-fixing/:fixtureId" element={<MatchFixingPage />} />
          <Route path="log" element={<AuditLogPage />} />
          <Route path="how-to-play" element={<HowToPlayPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="inbox" element={<InboxPage />} />
          <Route
            path="*"
            element={
              <>
                <PageTitle>Sayfa bulunamadı</PageTitle>
                <Link to="/" className="inline-flex min-h-11 items-center text-home underline">
                  Ana sayfaya dön
                </Link>
              </>
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}
