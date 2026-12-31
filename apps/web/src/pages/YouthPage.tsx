import { RosterPhoto } from "@/features/squad/RosterPhoto";
import {
  AGE_OUT_DECISION_LABELS,
  AGE_OUT_DECISIONS,
  POSITION_LABELS,
  TRAINING_FOCUS_LABELS,
  YOUTH_BENCH_MAX,
  YOUTH_SQUAD_MAX,
  YOUTH_STARTERS,
  type AgeOutDecision,
  type YouthLeague,
  type YouthLineup,
  type YouthPlayer,
  type YouthSquad,
} from "@kagz/shared";
import { useEffect, useState } from "react";
import { ChevronRight, Dumbbell } from "lucide-react";
import { Link, useParams } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HowItWorks } from "@/components/HowItWorks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SegmentedTabs, useTabParam } from "@/components/ui/tabs";
import { fieldClass } from "@/features/admin/ActionSheet";
import {
  useClubScout,
  useClubs,
  useMe,
  useMoveSquadPlayer,
  useReleaseYouthPlayer,
  useSaveAgeOutDecision,
  useSaveYouthLineup,
  useTraining,
  useYouthLeague,
  useYouthSquad,
} from "@/hooks/queries";
import { YouthProspects } from "@/features/youth/YouthProspects";
import { ScoutOutlookCard } from "@/features/scout/ScoutOutlook";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";
import { abilityTone } from "@/lib/rating";

type Role = "starter" | "bench" | "none";
const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "starter", label: "İlk 11" },
  { value: "bench", label: "Yedek" },
  { value: "none", label: "Kadro dışı" },
];

const byAbility = (a: YouthPlayer, b: YouthPlayer) =>
  b.player.currentAbility - a.player.currentAbility;

/** Kayıtlı seçim; yoksa otomatik öneri (MY sırasıyla ilk 11 ve 7 yedek, sunucu da benzer seçer). */
function rolesOf(l: YouthLineup | null, players: YouthPlayer[]): Record<string, Role> {
  const lineup = l ?? {
    starters: [...players]
      .sort(byAbility)
      .slice(0, YOUTH_STARTERS)
      .map((y) => y.player.id),
    bench: [...players]
      .sort(byAbility)
      .slice(YOUTH_STARTERS, YOUTH_STARTERS + YOUTH_BENCH_MAX)
      .map((y) => y.player.id),
  };
  return Object.fromEntries([
    ...lineup.starters.map((id) => [id, "starter" as const]),
    ...lineup.bench.map((id) => [id, "bench" as const]),
  ]);
}

const YOUTH_SECTIONS = ["kadro", "lig", "sezon-sonu"] as const;

/**
 * PAF takım (GAME_DESIGN > PAF takım ve altyapı). Kadro herkese açık; kendi kulübünde maç kadrosu
 * (11 + 7, seçilmezse otomatik), A takıma alma ve sezon sonu 21 yaş kararları. Sayfa sekmelidir
 * (`?bolum=lig`): Kadro, PAF ligi ve kendi kulübünde Sezon sonu (21 yaş kararları, gelecek sezonun
 * gençleri).
 */
export function YouthPage() {
  const { clubId: paramId } = useParams();
  const me = useMe();
  const ownClubId = me.data?.user?.clubId ?? undefined;
  const clubId = paramId ?? ownClubId;
  const isOwn = !!clubId && clubId === ownClubId;
  const squad = useYouthSquad(clubId);
  const clubs = useClubs();
  const league = useYouthLeague();
  const clubName = clubs.data?.find((c) => c.id === clubId)?.name;
  const [tabParam, setTab] = useTabParam("bolum", YOUTH_SECTIONS);
  // Sezon sonu sekmesi yalnızca kendi kulübünde vardır.
  const tab = !isOwn && tabParam === "sezon-sonu" ? "kadro" : tabParam;
  const agingOut = squad.data?.players.filter((y) => y.agesOut) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{isOwn || !clubName ? "PAF takım" : `${clubName} · PAF`}</PageTitle>
      {!clubId ? (
        <>
          <NoClubPlaceholder />
          <YouthLeagueCard league={league} ownClubId={clubId} />
        </>
      ) : (
        <>
          {squad.data && (
            <p className="-mt-2 text-sm text-muted">
              {squad.data.players.length} / {YOUTH_SQUAD_MAX} oyuncu · 21 yaş ve altı
            </p>
          )}
          <SegmentedTabs
            label="PAF bölümleri"
            value={tab}
            onChange={setTab}
            tabs={[
              { key: "kadro", label: "Kadro" },
              { key: "lig", label: "PAF ligi" },
              ...(isOwn
                ? [
                    {
                      key: "sezon-sonu" as const,
                      // Sayı sekmeyi iki satıra taşırıyor; bekleyen karar küçük bir noktayla belirtilir.
                      label: (
                        <>
                          Sezon sonu
                          {agingOut.length > 0 && (
                            <>
                              <span
                                aria-hidden
                                className="ml-1.5 inline-block size-2 rounded-full bg-warning align-middle"
                              />
                              <span className="sr-only">: {agingOut.length} oyuncu için karar</span>
                            </>
                          )}
                        </>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {tab === "lig" ? (
            <YouthLeagueCard league={league} ownClubId={clubId} />
          ) : squad.isLoading ? (
            <LoadingList rows={5} kind="player" />
          ) : squad.error || !squad.data ? (
            <ErrorBox error={squad.error} />
          ) : null}
          {squad.data && (
            // Kadro sekmesi gizlenince de bağlı kalır: kaydedilmemiş 11 seçimi sekme değişince
            // kaybolmaz.
            <div hidden={tab !== "kadro"} className="flex flex-col gap-4">
              {isOwn && <YouthTrainingLink clubId={clubId} />}
              {isOwn && <YouthProspects squad={squad.data} />}
              {isOwn && squad.data.players.some((y) => y.isFiller) && <FillerNote />}
              {isOwn ? <OwnYouth squad={squad.data} /> : <YouthList players={squad.data.players} />}
            </div>
          )}
          {squad.data && isOwn && tab === "sezon-sonu" && (
            <>
              {agingOut.length > 0 ? (
                <AgeOutCard squad={squad.data} players={agingOut} />
              ) : (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">
                  Bu sezon sonunda 21 yaşını geçen PAF oyuncun yok; karar vermen gerekmiyor.
                </p>
              )}
              <OwnScoutCard clubId={clubId} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Avcın ve gelecek sezonun gençleri; avcı sayfasına bağlantı. */
function OwnScoutCard({ clubId }: { clubId: string }) {
  const scout = useClubScout(clubId);
  return scout.data ? <ScoutOutlookCard data={scout.data} /> : null;
}

/**
 * Dolgu genç kuralları (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): kadroda "Dolgu" rozetli
 * oyuncu varsa kendi menajerine gösterilir.
 */
function FillerNote() {
  return (
    <HowItWorks title="Dolgu rozetli gençler ne demek?">
      <p>
        <strong>Dolgu</strong> rozetli gençler kadroyu 15'e tamamlamak için gelir; avcının bulduğu
        gençlerden zayıftır. Eksik kadro her hafta kendiliğinden dolar.
      </p>
      <p>21 yaşını geçmeden lige satılamaz, serbest bırakılırsa havuza düşmez, ligden ayrılır.</p>
      <p>
        Yeni sezonda avcının gençlerine yer gerekirse en zayıf dolgular ayrılır; tutmak istediğini A
        takıma al.
      </p>
    </HowItWorks>
  );
}

function PlayerLine({ y }: { y: YouthPlayer }) {
  const p = y.player;
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <Link
        to={`/players/${p.id}`}
        className="block min-h-11 content-center truncate font-medium underline-offset-2 hover:underline"
      >
        <span className="mr-2 inline-block size-9 overflow-hidden rounded-full align-middle">
          <RosterPhoto id={p.id} slot={p.portraitSlot} fallback={p.lastName.slice(0, 1)} />
        </span>
        {p.firstName} {p.lastName}
      </Link>
      <span className="text-xs text-muted tabular-nums">
        {POSITION_LABELS[p.position]} · {p.age} yaş · MY{" "}
        <span className={cn("font-semibold", abilityTone(p.currentAbility))}>
          {p.currentAbility}
        </span>{" "}
        · PO {p.potentialRange.min}–{p.potentialRange.max}
      </span>
      {(y.isNew || y.isFiller || y.isWeekly || y.agesOut || y.movedThisWeek) && (
        <span className="mt-1 flex flex-wrap gap-1">
          {y.isNew && <Badge className="bg-success/15 text-success">Yeni</Badge>}
          {y.isFiller && <Badge variant="warning">Dolgu</Badge>}
          {y.isWeekly && <Badge variant="outline">Haftalık öneri</Badge>}
          {y.agesOut && <Badge variant="outline">Sezon sonu 21+</Badge>}
          {y.movedThisWeek && <Badge variant="outline">Bu hafta taşındı</Badge>}
        </span>
      )}
    </span>
  );
}

function YouthList({ players }: { players: YouthPlayer[] }) {
  if (players.length === 0) return <p className="text-sm text-muted">PAF kadrosu boş.</p>;
  return (
    <Card>
      <CardContent className="pt-4">
        <ul className="flex flex-col" aria-label="PAF kadrosu">
          {[...players].sort(byAbility).map((y) => (
            <li
              key={y.player.id}
              className="flex border-b border-border/50 py-2 text-sm last:border-0"
            >
              <PlayerLine y={y} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function OwnYouth({ squad }: { squad: YouthSquad }) {
  const save = useSaveYouthLineup();
  const move = useMoveSquadPlayer();
  const release = useReleaseYouthPlayer();
  // Serbest bırakma onayı açık olan oyuncu ve son bırakılanın adı.
  const [releasing, setReleasing] = useState<string | null>(null);
  const [released, setReleased] = useState<string | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>(() =>
    rolesOf(squad.lineup, squad.players),
  );
  const [dirty, setDirty] = useState(false);
  // Sunucudaki kadro değişince (ör. oyuncu taşındı) kaydedilmemiş değişiklik yoksa eşitle.
  useEffect(() => {
    if (!dirty) setRoles(rolesOf(squad.lineup, squad.players));
  }, [squad.lineup, squad.players, dirty]);

  const ids = new Set(squad.players.map((y) => y.player.id));
  const pick = (r: Role) => Object.keys(roles).filter((id) => roles[id] === r && ids.has(id));
  const starters = pick("starter");
  const bench = pick("bench");
  const valid = starters.length === YOUTH_STARTERS && bench.length <= YOUTH_BENCH_MAX;
  const auto = squad.lineup === null;

  const setRole = (id: string, r: Role) => {
    setRoles((m) => ({ ...m, [id]: r }));
    setDirty(true);
    save.reset();
  };
  const submit = (lineup: YouthLineup | null) =>
    save.mutate(
      { clubId: squad.clubId, lineup },
      {
        onSuccess: (s) => {
          setRoles(rolesOf(s.lineup, s.players));
          setDirty(false);
        },
      },
    );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Maç kadrosu</CardTitle>
          <p className="text-sm text-muted">
            {auto && !dirty
              ? "Şu an otomatik: sunucu her maçta en iyi 11'i ve yedekleri seçer (aşağıdaki öneri gibi). Değiştirip kaydedersen senin seçimin geçerli olur."
              : "Kendi seçimin. PAF taktiğini sistem kurar; sen yalnızca oyuncuları seçersin."}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {(move.error ?? release.error) && (
            <p role="alert" className="text-sm text-danger">
              {(move.error ?? release.error)!.message}
            </p>
          )}
          {released && !release.error && (
            <p role="status" className="text-sm text-success">
              {released} serbest bırakıldı.
            </p>
          )}
          <ul className="flex flex-col" aria-label="PAF kadrosu">
            {[...squad.players].sort(byAbility).map((y) => {
              const id = y.player.id;
              const name = `${y.player.firstName} ${y.player.lastName}`;
              return (
                <li
                  key={id}
                  className="flex flex-col gap-2 border-b border-border/50 py-2 text-sm last:border-0"
                >
                  <PlayerLine y={y} />
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                    <label>
                      <span className="sr-only">{name} rolü</span>
                      <select
                        className={cn(fieldClass, "h-11")}
                        value={roles[id] ?? "none"}
                        onChange={(e) => setRole(id, e.target.value as Role)}
                      >
                        {ROLE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      variant="outline"
                      className="h-11"
                      aria-label={`${name}: A takıma al`}
                      disabled={y.movedThisWeek || move.isPending}
                      onClick={() => {
                        save.reset();
                        move.mutate({ clubId: squad.clubId, playerId: id, to: "first" });
                      }}
                    >
                      A takıma al
                    </Button>
                    <Button
                      variant={releasing === id ? "default" : "outline"}
                      className={cn("h-11 px-3", releasing !== id && "text-danger")}
                      aria-label={`${name}: serbest bırak`}
                      aria-pressed={releasing === id}
                      disabled={release.isPending}
                      onClick={() => setReleasing(releasing === id ? null : id)}
                    >
                      Bırak
                    </Button>
                  </div>
                  {releasing === id && (
                    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
                      <p>
                        <strong>{name}</strong> serbest bırakılsın mı? {releaseNote(y)}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="outline"
                          className="min-h-11"
                          onClick={() => setReleasing(null)}
                        >
                          Vazgeç
                        </Button>
                        <Button
                          className="min-h-11 bg-danger hover:bg-danger/90"
                          disabled={release.isPending}
                          onClick={() => {
                            save.reset();
                            move.reset();
                            setReleased(null);
                            release.mutate(
                              { clubId: squad.clubId, playerId: id },
                              {
                                onSuccess: () => {
                                  setReleasing(null);
                                  setReleased(name);
                                },
                              },
                            );
                          }}
                        >
                          Serbest bırak
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="vv-pin sticky bottom-[calc(3.5rem+var(--voice-bar,0px)+env(safe-area-inset-bottom))] -mx-4 flex flex-col gap-2 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur md:bottom-[var(--voice-bar-md,0px)]">
            <p
              className={cn("text-sm tabular-nums", valid ? "text-muted" : "text-danger")}
              aria-live="polite"
            >
              İlk 11: {starters.length}/{YOUTH_STARTERS} · Yedek: {bench.length}/{YOUTH_BENCH_MAX}
              {save.isSuccess && !dirty && <span className="ml-2 text-success">Kaydedildi</span>}
            </p>
            {save.error && (
              <p role="alert" className="text-sm text-danger">
                {save.error.message}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="h-11"
                disabled={(auto && !dirty) || save.isPending}
                onClick={() => submit(null)}
              >
                Otomatiğe dön
              </Button>
              <Button
                className="h-11"
                disabled={!valid || !dirty || save.isPending}
                onClick={() => submit({ starters, bench })}
              >
                Kadroyu kaydet
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

/** Serbest bırakma onayında yazılan sonuç (GAME_DESIGN › PAF takım ve altyapı › Serbest bırakma). */
function releaseNote(y: YouthPlayer): string {
  const where = y.isFiller
    ? "Dolgu genç havuza düşmez, ligden ayrılır."
    : y.isWeekly
      ? "Haftalık öneriden gelen genç havuza düşmez, ligden ayrılır."
      : "Oyuncu sıradaki transfer döneminde havuza çıkar; başka kulüp alabilir.";
  return `Tazminat yok (A takımdan gönderilmiş, sözleşmesi süren oyuncuda kalan sözleşmenin yarısı ödenir). ${where} Geri alınamaz.`;
}

function AgeOutCard({ squad, players }: { squad: YouthSquad; players: YouthPlayer[] }) {
  const save = useSaveAgeOutDecision();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sezon sonu: 21 yaş</CardTitle>
        <p className="text-sm text-muted">
          Bu oyuncular sezon sonunda PAF'ta kalamaz. Kararını şimdiden seçebilirsin; seçmezsen A
          takımda yer varsa oraya alınır, yoksa havuza konur.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {save.error && (
          <p role="alert" className="text-sm text-danger">
            {save.error.message}
          </p>
        )}
        <ul className="flex flex-col gap-3" aria-label="21 yaş kararları">
          {players.map((y) => {
            const name = `${y.player.firstName} ${y.player.lastName}`;
            return (
              <li key={y.player.id} className="flex flex-col gap-2 text-sm">
                <PlayerLine y={y} />
                <label>
                  <span className="sr-only">{name} için sezon sonu kararı</span>
                  <select
                    className={cn(fieldClass, "h-11")}
                    value={squad.decisions?.[y.player.id] ?? ""}
                    disabled={save.isPending}
                    onChange={(e) =>
                      save.mutate({
                        clubId: squad.clubId,
                        playerId: y.player.id,
                        decision: (e.target.value || null) as AgeOutDecision | null,
                      })
                    }
                  >
                    <option value="">Seçilmedi (otomatik)</option>
                    {AGE_OUT_DECISIONS.map((d) => (
                      <option key={d} value={d}>
                        {AGE_OUT_DECISION_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function YouthLeagueCard({
  league,
  ownClubId,
}: {
  league: ReturnType<typeof useYouthLeague>;
  ownClubId: string | undefined;
}) {
  const clubs = useClubs();
  const name = (id: string) => clubs.data?.find((c) => c.id === id)?.shortName ?? id;
  const full = (id: string) => clubs.data?.find((c) => c.id === id)?.name ?? id;

  return (
    <Card>
      <CardHeader>
        <CardTitle>PAF ligi</CardTitle>
        <p className="text-sm text-muted">
          PAF takımları A takım maçlarıyla aynı gün kendi aralarında oynar.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {league.isLoading ? (
          <LoadingList rows={3} />
        ) : league.error || !league.data ? (
          <ErrorBox error={league.error} />
        ) : (
          <>
            <LeagueTable data={league.data} full={full} ownClubId={ownClubId} />
            {league.data.lastRound && (
              <section aria-label="Son hafta">
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                  {league.data.lastRound.round}. hafta sonuçları
                </h3>
                <ul className="flex flex-col gap-2">
                  {league.data.lastRound.results.map((r) => (
                    <li
                      key={r.homeClubId}
                      className="rounded-md border border-border/60 px-3 py-2 text-sm"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate">{name(r.homeClubId)}</span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {r.score.home} – {r.score.away}
                        </span>
                        <span className="truncate text-right">{name(r.awayClubId)}</span>
                      </span>
                      {r.scorers.length > 0 && (
                        <span className="mt-1 block text-xs text-muted">
                          {r.scorers.map((s) => `${s.name} ${s.minute}'`).join(", ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LeagueTable({
  data,
  full,
  ownClubId,
}: {
  data: YouthLeague;
  full: (id: string) => string;
  ownClubId: string | undefined;
}) {
  return (
    <table className="w-full text-sm tabular-nums" aria-label="PAF ligi puan durumu">
      <thead className="text-xs text-muted">
        <tr>
          <th className="w-8 py-1 text-left font-normal">#</th>
          <th className="py-1 text-left font-normal">Kulüp</th>
          <th className="w-8 py-1 text-right font-normal">O</th>
          <th className="w-10 py-1 text-right font-normal">Av</th>
          <th className="w-10 py-1 text-right font-normal">P</th>
        </tr>
      </thead>
      <tbody>
        {data.rows.map((r) => (
          <tr
            key={r.clubId}
            className={cn("border-t border-border/50", r.clubId === ownClubId && "bg-surface-2")}
          >
            <td className="py-1.5">{r.position}</td>
            <td className="max-w-0 truncate py-1.5">{full(r.clubId)}</td>
            <td className="py-1.5 text-right">{r.played}</td>
            <td className="py-1.5 text-right">
              {r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference}
            </td>
            <td className="py-1.5 text-right font-semibold">{r.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** PAF'ın ayrı antrenman odağına kısa yol. */
function YouthTrainingLink({ clubId }: { clubId: string }) {
  const training = useTraining(clubId, "youth");
  const focus = training.data?.focus;
  return (
    <Link
      to="/training?squad=youth"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Dumbbell className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">
        PAF antrenman odağı
        {focus && <span className="ml-2 font-semibold">{TRAINING_FOCUS_LABELS[focus]}</span>}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}
