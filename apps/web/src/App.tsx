import { Link, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AdminPage } from "@/pages/AdminPage";
import { ClubPage } from "@/pages/ClubPage";
import { PageTitle } from "@/pages/common";
import { FixturesPage } from "@/pages/FixturesPage";
import { HomePage } from "@/pages/HomePage";
import { MatchPage } from "@/pages/MatchPage";
import { TacticPage } from "@/pages/TacticPage";

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="club" element={<ClubPage />} />
        <Route path="clubs/:clubId" element={<ClubPage />} />
        <Route path="tactic" element={<TacticPage />} />
        <Route path="fixtures" element={<FixturesPage />} />
        <Route path="matches/:fixtureId" element={<MatchPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route
          path="*"
          element={
            <>
              <PageTitle>Sayfa bulunamadı</PageTitle>
              <Link to="/" className="text-home underline">
                Ana sayfaya dön
              </Link>
            </>
          }
        />
      </Route>
    </Routes>
  );
}
