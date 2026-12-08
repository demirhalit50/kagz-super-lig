import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmailPreferencesCard } from "@/features/account/EmailPreferencesCard";
import { PushNotificationsCard } from "@/features/account/PushNotificationsCard";
import { useLogout, useMe } from "@/hooks/queries";
import { LoadingList, PageTitle } from "./common";

const ROLE_LABEL = { player: "Menajer", guest: "Misafir", admin: "Yönetici" } as const;

/** Hesabım: hesap bilgisi, telefon bildirimi, e-posta tercihleri ve çıkış. */
export function ProfilePage() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const user = me.data?.user;
  if (me.isLoading) return <LoadingList rows={3} />;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Hesabım</PageTitle>
      {user && (
        <Card>
          <CardHeader>
            <CardTitle>{user.displayName}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="text-muted">
              {ROLE_LABEL[user.role]} · <span className="break-all">{user.email}</span>
            </p>
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              disabled={logout.isPending}
              onClick={() => logout.mutate(undefined, { onSettled: () => navigate("/login") })}
            >
              <LogOut /> Çıkış yap
            </Button>
          </CardContent>
        </Card>
      )}
      <PushNotificationsCard />
      <EmailPreferencesCard />
    </div>
  );
}
