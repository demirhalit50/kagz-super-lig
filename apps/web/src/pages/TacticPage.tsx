import { ROLE_LABELS } from "@kagz/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMe, useTactic } from "@/hooks/queries";
import { LoadingList, PageTitle, Placeholder } from "./common";

const INSTRUCTION_LABELS = {
  mentality: "Oyun anlayışı",
  pressing: "Pres yoğunluğu",
  defensiveLine: "Savunma hattı",
  tempo: "Tempo",
  width: "Genişlik",
  passingStyle: "Pas stili",
} as const;

/** Taktik ekranı iskeleti. Düzenleme (dokun-seç / sürükle-bırak) Faz 2'de. */
export function TacticPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const tactic = useTactic(clubId);

  if (!me.data?.user) {
    return (
      <>
        <PageTitle>Taktik</PageTitle>
        <Placeholder phase="Giriş gerekli">
          Taktik kaydetmek için giriş yapmalısın (Faz 2).
        </Placeholder>
      </>
    );
  }

  const saved = tactic.data?.tactic?.tactic;
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Taktik</PageTitle>
      {tactic.isLoading ? (
        <LoadingList rows={2} />
      ) : !saved ? (
        <Placeholder phase="Kayıtlı taktik yok">
          Maçlarda otomatik dizilim kullanılacak. Taktik düzenleyici Faz 2'de geliyor.
        </Placeholder>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Formasyon: {saved.formation}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="text-sm">
                {saved.lineup.map((s) => (
                  <li
                    key={s.slot}
                    className="flex justify-between border-b border-border/50 py-1.5"
                  >
                    <span className="text-muted">#{s.slot + 1}</span>
                    <span>{ROLE_LABELS[s.role]}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Takım talimatları</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="text-sm">
                {Object.entries(INSTRUCTION_LABELS).map(([key, label]) => (
                  <div key={key} className="flex justify-between border-b border-border/50 py-1.5">
                    <dt className="text-muted">{label}</dt>
                    <dd className="tabular-nums">
                      {saved.instructions[key as keyof typeof INSTRUCTION_LABELS]} / 5
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
