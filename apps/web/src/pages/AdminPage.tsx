import { useMutation } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAdminSettings, useMe } from "@/hooks/queries";
import { api } from "@/lib/api";
import { InviteCard } from "@/features/admin/InviteCard";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";

/** Admin paneli iskeleti. Tam panel Faz 2'de; her işlem sunucuda audit_log'a yazılır. */
export function AdminPage() {
  const me = useMe();
  const isAdmin = me.data?.user?.role === "admin";
  const settings = useAdminSettings(isAdmin);
  const runMatchday = useMutation({ mutationFn: () => api.adminRunMatchday() });

  if (!isAdmin) {
    return (
      <>
        <PageTitle>Admin</PageTitle>
        <Placeholder phase="Yetki yok">Bu sayfa yalnızca lig yöneticileri içindir.</Placeholder>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageTitle
        action={
          <Button onClick={() => runMatchday.mutate()} disabled={runMatchday.isPending}>
            <Play /> Maç gününü çalıştır
          </Button>
        }
      >
        Admin
      </PageTitle>
      {runMatchday.isSuccess && (
        <p className="text-sm text-success">İş kuyruğa alındı: {runMatchday.data.jobId}</p>
      )}
      {runMatchday.error && <ErrorBox error={runMatchday.error} />}

      <InviteCard />

      <Card>
        <CardHeader>
          <CardTitle>Denge ayarları</CardTitle>
        </CardHeader>
        <CardContent>
          {settings.isLoading ? (
            <LoadingList rows={3} />
          ) : settings.error ? (
            <ErrorBox error={settings.error} />
          ) : (
            <ul className="text-sm">
              {settings.data?.map((s) => (
                <li
                  key={s.key}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 py-2"
                >
                  <code className="text-xs text-muted">{s.key}</code>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-xs">{JSON.stringify(s.value)}</span>
                    {s.isDefault && <Badge variant="outline">varsayılan</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
