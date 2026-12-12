import { Link, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { InvitePage } from "@/features/auth/InvitePage";
import { JoinPage } from "@/features/auth/JoinPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { ForgotPasswordPage, ResetPasswordPage } from "@/features/auth/PasswordResetPages";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { AdminPage } from "@/pages/AdminPage";
import { MatchFixingPage } from "@/pages/MatchFixingPage";
import { AuditLogPage } from "@/pages/AuditLogPage";
import { InboxPage } from "@/pages/InboxPage";
import { ClubPage } from "@/pages/ClubPage";
import { ClubIdentityPage } from "./pages/ClubIdentityPage";
import { CreateClubPage } from "./pages/CreateClubPage";
import { ClubSongsPage } from "./pages/ClubSongsPage";
import { CrestPage } from "./pages/CrestPage";
import { KitPage } from "./pages/KitPage";
import { MascotPage } from "./pages/MascotPage";
import { FeatureGate, PageTitle } from "@/pages/common";
import { FixturesPage } from "@/pages/FixturesPage";
import { HomePage } from "@/pages/HomePage";
import { MatchPage } from "@/pages/MatchPage";
import { AuctionPage } from "@/pages/AuctionPage";
import { FinancePage } from "@/pages/FinancePage";
import { PlayerPage } from "@/pages/PlayerPage";
import { TradePage } from "@/pages/TradePage";
import { FriendliesPage } from "@/pages/FriendliesPage";
import { TacticPage } from "@/pages/TacticPage";
import { TrainingPage } from "@/pages/TrainingPage";
import { CoachPage } from "@/pages/CoachPage";
import { AnalystPage } from "@/pages/AnalystPage";
import { ScoutPage } from "@/pages/ScoutPage";
import { YouthPage } from "@/pages/YouthPage";
import { FacilitiesPage } from "@/pages/FacilitiesPage";
import { GoalOfWeekPage } from "./pages/GoalOfWeekPage";
import { TeamOfWeekPage } from "./pages/TeamOfWeekPage";
import { LeagueRecordsPage } from "./pages/LeagueRecordsPage";
import { AwardsPage } from "./pages/AwardsPage";
import { VoicePage } from "./pages/VoicePage";
import { Goal3DPage } from "./pages/Goal3DPage";
import { MuseumPage } from "./pages/MuseumPage";
import { BettingPage } from "./pages/BettingPage";
import { MarketPage } from "./pages/MarketPage";
import { NewsPage } from "@/pages/NewsPage";
import { HowToPlayPage } from "@/pages/HowToPlayPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { ManagerPage, ManagersPage } from "@/pages/ManagersPage";
import { SeasonGoalPage } from "@/pages/SeasonGoalPage";
import { TournamentDetailPage, TournamentPage } from "@/pages/TournamentPage";

export function App() {
  return (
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
  );
}
