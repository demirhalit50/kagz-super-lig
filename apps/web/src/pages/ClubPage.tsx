import { ExpiringContractsWarning } from "@/features/finance/ContractPanel";
import {
  ADMIN_REASON_MIN,
  clubKits,
  KIT_IMAGE_SIDES,
  KIT_KIND_LABELS,
  KIT_KINDS,
  kitImageField,
  ROLE_LABELS,
  TRAINING_FOCUS_LABELS,
  YOUTH_MAX_AGE,
  type Club,
  type KitImageSide,
  type KitKind,
  type PlayerPublic,
} from "@kagz/shared";
import {
  ArrowLeftRight,
  Building2,
  ChevronRight,
  ClipboardList,
  Dumbbell,
  Handshake,
  Landmark,
  Music,
  PawPrint,
  Shield,
  Shirt,
  Sprout,
  Store,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ClubEmblems } from "@/components/ClubEmblems";
import { KitShowcase } from "@/components/Kit";
import { ClubIdentity } from "@/features/club/ClubIdentity";
import { ClubSongsCard } from "@/features/club-songs/ClubSongsCard";
import { isFeatureReady } from "@/lib/features";
import { ManagerCard, useClubLook } from "@/features/cosmetics/Look";
import { useClubTroll } from "@/features/trolls/effects";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BENCH_MAX,
  groupSquad,
  lineupChanges,
  type LineupChange,
  SQUAD_MAX,
  SQUAD_MIN,
  squadSizeStatus,
  type SquadGroups,
} from "@/features/squad/squad-groups";
import { fullName } from "@/features/squad/player-utils";
import { RivalryCard } from "@/features/derby/Derby";
import { ScenePhoto } from "@/features/scene/ScenePhoto";
import { SeasonPositionCard } from "@/features/league/SeasonPositionChart";
import { toStatusMap, type StatusMap } from "@/features/squad/PlayerStatus";
import { PortraitClub } from "@/features/squad/SquadPortrait";
import { SquadView, type SquadSection } from "@/features/squad/SquadView";
import {
  useAdminRemoveCrest,
  useAdminRemoveKitImage,
  useClub,
  useClubCoach,
  useClubFacilities,
  useClubFinance,
  useClubMuseum,
  useClubs,
  useMe,
  useMoveSquadPlayer,
  useSquadCondition,
  useTactic,
  useTraining,
  useYouthSquad,
  useSponsors,
  useInterim,
  useManagers,
} from "@/hooks/queries";
import { InterimBanner } from "@/features/league/InterimBanner";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DivisionBadge } from "@/features/league/Divisions";
import { SegmentedTabs, useTabParam } from "@/components/ui/tabs";
import { ErrorBox, LoadingList } from "./common";

/**
 * Kulübüm / kulüp detayı + kadro. `/club` kullanıcının kulübünü, `/clubs/:clubId` herhangi bir
 * kulübü gösterir. Kendi kulübünde kadro ilk 11 / yedekler / kadro dışı olarak gruplanır;
 * başka kulübün taktiği gizli olduğu için orada düz liste gösterilir.
 */
/** Stadyum adı (trol varsa sahte ad). */
function StadiumName({ clubId, name }: { clubId: string; name: string }) {
  const troll = useClubTroll(clubId, "stadiumName");
  return <p className="truncate text-sm text-muted">Stadyum: {troll?.text ?? name}</p>;
}

/** Menajerin kozmetikli kartı (bot kulüpte yok). */
function ClubManagerCard({
  clubId,
  isOwn,
  isAdmin,
}: {
  clubId: string;
  isOwn: boolean;
  isAdmin: boolean;
}) {
  const look = useClubLook(clubId);
  if (!look) return null;
  return (
    <div className="mb-4">
      <ManagerCard clubLook={look} isAdmin={isAdmin}>
        {isOwn && (
          <Link
            to="/market"
            aria-label="Kara market"
            className="flex size-11 items-center justify-center rounded-md bg-black/20 hover:bg-black/30"
          >
            <Store className="size-5" />
          </Link>
        )}
      </ManagerCard>
    </div>
  );
}

const CLUB_SECTIONS = ["kadro", "kulup"] as const;

export function ClubPage() {
  const { clubId: paramId } = useParams();
  const navigate = useNavigate();
  const me = useMe();
  const clubs = useClubs();
  const ownClubId = me.data?.user?.clubId ?? undefined;
  const clubId = paramId ?? ownClubId ?? clubs.data?.[0]?.id;
  const isOwn = !!clubId && clubId === ownClubId;
  const club = useClub(clubId);
  const tactic = useTactic(isOwn ? clubId : undefined);
  const condition = useSquadCondition(isOwn ? clubId : undefined);
  const status = toStatusMap(condition.data?.players);

  const players = club.data?.players;
  // Kadro, sıradaki maçta oynayacak dizilimle gruplanır (sakat / cezalı yerine giren dahil); sunucu
  // onu hesaplayamadıysa (11 oyuncu çıkmıyor) kayıtlı taktikle.
  const lineup = useMemo(() => {
    if (!isOwn || !players || players.length < 11 || tactic.isPending || tactic.isError) {
      return null;
    }
    const saved = tactic.data.tactic?.tactic;
    const match = tactic.data.matchTactic;
    const fromMatch = match ? groupSquad(players, match.tactic) : null;
    if (fromMatch && match) {
      return {
        grouped: fromMatch,
        auto: match.source === "auto",
        changes: lineupChanges(players, saved, match.tactic),
      };
    }
    const fromSaved = groupSquad(players, saved);
    return fromSaved ? { grouped: fromSaved, auto: false, changes: [] } : null;
  }, [isOwn, players, tactic.isPending, tactic.isError, tactic.data]);
  const hasSaved = !!tactic.data?.tactic;

  const loading = club.isLoading || (!clubId && clubs.isLoading) || (isOwn && tactic.isLoading);
  // Uzun sayfa iki bölümde: kadro (varsayılan) ve kulübün kendisi (kimlik, bağlantılar, formalar…).
  const [section, setSection] = useTabParam("bolum", CLUB_SECTIONS);

  return (
    <div>
      {loading ? (
        <LoadingList kind="player" />
      ) : club.error ? (
        <ErrorBox error={club.error} />
      ) : club.data ? (
        <>
          <header className="club-cover relative isolate -mx-4 -mt-4 mb-3 flex min-h-64 flex-col justify-between overflow-hidden px-4 pt-3 pb-3 md:mx-0 md:mt-0 md:rounded-2xl">
            <ScenePhoto photo="celebration" color={club.data.club.primaryColor} />
            <div className="flex items-start justify-between">
              <SquadCount count={club.data.players.length} />
              {clubs.data && (
                <span className="relative inline-flex size-11 items-center justify-center rounded-full bg-black/55 focus-within:ring-2 focus-within:ring-home">
                  <ArrowLeftRight className="size-5" aria-hidden />
                  <select
                    aria-label="Kulüp seç"
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    value={clubId ?? ""}
                    onChange={(e) => navigate(`/clubs/${e.target.value}`)}
                  >
                    {clubs.data.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </span>
              )}
            </div>
            <div className="scene-text flex items-end gap-3">
              <ClubEmblems club={club.data.club} />
              <div className="min-w-0 flex-1">
                <h1 className="text-2xl leading-tight font-bold [overflow-wrap:anywhere]">
                  {club.data.club.name}
                </h1>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-200">
                  <DivisionBadge club={club.data.club} />
                  <OwnerName clubId={club.data.club.id} name={club.data.club.ownerName} />
                  <b className="text-foreground">
                    Güç{" "}
                    {Math.round(
                      club.data.players.reduce((s, p) => s + p.currentAbility, 0) /
                        Math.max(1, club.data.players.length),
                    )}
                  </b>
                </p>
              </div>
            </div>
          </header>
          {isOwn && (
            <nav aria-label="Kulüp yönetimi" className="club-tools">
              <Link to="/tactic">
                <ClipboardList aria-hidden />
                Taktik
              </Link>
              <Link to="/training">
                <Dumbbell aria-hidden />
                Antrenman
              </Link>
              <Link to="/finance">
                <Wallet aria-hidden />
                Finans
              </Link>
            </nav>
          )}

          {!isOwn && ownClubId && !club.data.club.isBot && club.data.club.ownerName && (
            <Link
              to={`/friendlies?club=${club.data.club.id}`}
              className="mb-4 flex min-h-11 items-center justify-center gap-2 rounded-md border border-border text-sm font-medium hover:bg-surface-2"
            >
              <Handshake className="size-4" aria-hidden />
              Dostluk maçı teklif et
            </Link>
          )}
          <SegmentedTabs
            label="Kulüp bölümleri"
            className="mb-4"
            tabs={[
              { key: "kadro", label: `Kadro (${club.data.players.length})` },
              { key: "kulup", label: "Kulüp" },
            ]}
            value={section}
            onChange={setSection}
          />

          {section === "kadro" ? (
            <PortraitClub.Provider value={club.data.club}>
              {isOwn && (
                <div className="mb-4">
                  <InterimBanner />
                </div>
              )}
              {isOwn && <SquadSizeWarning count={club.data.players.length} />}
              {isOwn && <ExpiringContractsWarning clubId={clubId} />}
              {lineup ? (
                <>
                  {lineup.auto && <AutoLineupNotice hasSaved={hasSaved} />}
                  {lineup.changes.length > 0 && <LineupChangesNotice changes={lineup.changes} />}
                  <GroupedSquad
                    clubId={club.data.club.id}
                    players={club.data.players}
                    grouped={lineup.grouped}
                    changes={lineup.changes}
                    status={status}
                  />
                </>
              ) : (
                <>
                  {isOwn && tactic.isSuccess && !hasSaved && <AutoLineupNotice hasSaved={false} />}
                  <SquadView
                    players={club.data.players}
                    status={status}
                    sheetFooter={
                      isOwn ? (p) => <OwnPlayerFooter clubId={clubId} player={p} /> : undefined
                    }
                  />
                </>
              )}
            </PortraitClub.Provider>
          ) : (
            <>
              <div className="mb-4">
                <StadiumName clubId={club.data.club.id} name={club.data.club.stadiumName} />
                <ClubSponsorLine clubId={club.data.club.id} />
              </div>
              <ClubIdentity
                club={club.data.club}
                isOwn={isOwn}
                isAdmin={me.data?.user?.role === "admin"}
              />
              <ClubManagerCard
                clubId={club.data.club.id}
                isOwn={isOwn}
                isAdmin={me.data?.user?.role === "admin"}
              />
              {isOwn && (
                <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <TrainingLink clubId={clubId} />
                  <CoachLink clubId={clubId} />
                  <YouthLink clubId={clubId} />
                  <FinanceLink clubId={clubId} />
                  <FacilitiesLink clubId={clubId} own />
                  <MuseumLink clubId={clubId} own />
                  <IdentityLink />
                  <CrestLink />
                  <ClubSongsLink />
                  <KitsLink />
                  <MascotLink />
                </div>
              )}
              {!isOwn && (
                <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <YouthLink clubId={club.data.club.id} />
                  <FacilitiesLink clubId={club.data.club.id} />
                  <MuseumLink clubId={club.data.club.id} />
                </div>
              )}

              {me.data?.user?.role === "admin" && club.data.club.crest?.kind === "image" && (
                <AdminCrestRemove clubId={club.data.club.id} />
              )}

              <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-4">
                <ClubSongsCard
                  clubId={club.data.club.id}
                  isAdmin={me.data?.user?.role === "admin"}
                />
                <KitsShowcaseCard club={club.data.club} isAdmin={me.data?.user?.role === "admin"} />
                <RivalryCard clubId={club.data.club.id} clubs={clubs.data} />
                <SeasonPositionCard club={club.data.club} />
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}

function SquadCount({ count }: { count: number }) {
  const status = squadSizeStatus(count);
  return (
    <Badge
      variant={status === "ok" ? "outline" : "warning"}
      className="shrink-0 bg-black/55 tabular-nums"
      title={`Kadro en az ${SQUAD_MIN}, en fazla ${SQUAD_MAX} oyuncu`}
    >
      {count} / {SQUAD_MAX}
    </Badge>
  );
}

function SquadSizeWarning({ count }: { count: number }) {
  const status = squadSizeStatus(count);
  if (status === "ok") return null;
  return (
    <p
      role="status"
      className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
    >
      {status === "short"
        ? `Kadroda en az ${SQUAD_MIN} oyuncu olmalı, şu an ${count}. Açık artırmadan oyuncu almalısın.`
        : `Kadro en fazla ${SQUAD_MAX} oyuncu olabilir, şu an ${count}.`}
    </p>
  );
}

function GroupedSquad({
  clubId,
  players,
  grouped,
  changes,
  status,
}: {
  clubId: string;
  players: PlayerPublic[];
  grouped: SquadGroups;
  changes: LineupChange[];
  status?: StatusMap;
}) {
  const replaced = new Map(changes.map((c) => [c.in.id, c.out]));
  const notes: Record<string, string> = {};
  for (const s of grouped.starters) {
    const out = replaced.get(s.player.id);
    notes[s.player.id] = out
      ? `${ROLE_LABELS[s.role]} · ${out.lastName} yerine`
      : ROLE_LABELS[s.role];
  }
  for (const p of grouped.bench) notes[p.id] = "Yedek";

  const sections: SquadSection[] = [
    {
      key: "starters",
      title: "İlk 11",
      meta: grouped.formation,
      players: grouped.starters.map((s) => s.player),
    },
    {
      key: "bench",
      title: "Yedekler",
      meta: `${grouped.bench.length} / ${BENCH_MAX}`,
      players: grouped.bench,
    },
    { key: "reserves", title: "Kadro dışı", players: grouped.reserves },
  ];

  return (
    <SquadView
      players={players}
      sections={sections}
      notes={notes}
      status={status}
      sheetFooter={(p) => <OwnPlayerFooter clubId={clubId} player={p} />}
    />
  );
}

function TacticLink() {
  return (
    <Link
      to="/tactic"
      className="flex min-h-11 items-center justify-center rounded-md border border-border text-sm hover:bg-surface-2"
    >
      Taktikte değiştir
    </Link>
  );
}

/** Sıradaki maçta otomatik dizilim oynayacak (kayıt yok ya da okunamıyor): tek satır. */
function AutoLineupNotice({ hasSaved }: { hasSaved: boolean }) {
  return (
    <Link
      to="/tactic"
      className="mb-3 flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm"
    >
      <span className="min-w-0 flex-1">
        {hasSaved ? "Taktiğin okunamadı" : "Taktik kaydetmedin"}: otomatik dizilim oynar
      </span>
      <span className="shrink-0 font-semibold text-home">Seç</span>
    </Link>
  );
}

/** Kayıtlı ilk 11'de sıradaki maçta oynayamayanların yerine girenler. */
function LineupChangesNotice({ changes }: { changes: LineupChange[] }) {
  return (
    <div
      role="status"
      className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
    >
      <p>Sıradaki maçta kayıtlı ilk 11'inde oynayamayanların yerine girenler:</p>
      <ul className="mt-1 list-disc pl-5">
        {changes.map((c) => (
          <li key={c.slot}>
            {fullName(c.in)}, {fullName(c.out)} yerine
          </li>
        ))}
      </ul>
      <p className="mt-1 text-muted">
        Değiştirmek için{" "}
        <Link to="/tactic" className="text-home underline">
          Taktik
        </Link>{" "}
        ekranına git.
      </p>
    </div>
  );
}

/** Kendi kulübünde antrenman odağına kısa yol. */
function TrainingLink({ clubId }: { clubId: string }) {
  const training = useTraining(clubId);
  const focus = training.data?.focus;
  return (
    <Link
      to="/training"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Dumbbell className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">
        Antrenman odağı
        {focus && <span className="ml-2 font-semibold">{TRAINING_FOCUS_LABELS[focus]}</span>}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi kulübünde finansa kısa yol (kullanılabilir para ile). */
function FinanceLink({ clubId }: { clubId: string }) {
  const finance = useClubFinance(clubId);
  return (
    <Link
      to="/finance"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Wallet className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">
        Finans
        {finance.data && (
          <span className="ml-2 font-semibold tabular-nums">
            {formatMoney(finance.data.available)}
          </span>
        )}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi kulübünde antrenöre kısa yol. */
function CoachLink({ clubId }: { clubId: string }) {
  const coach = useClubCoach(clubId);
  const c = coach.data?.coach;
  return (
    <Link
      to="/coach"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <ClipboardList className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        Antrenör
        {coach.data && <span className="ml-2 font-semibold">{c ? c.lastName : "Yok"}</span>}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Tesislere kısa yol (her kulüpte; seviyeler herkese açık). */
/** Kulüp müzesine kısa yol (kupa sayısıyla). */
/** Kendi kulübünde kimlik sayfasına kısa yol; yalnızca lig ara dönemdeyken görünür. */
function IdentityLink() {
  if (!useInterim()) return null;
  return (
    <Link
      to="/club/identity"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Shirt className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">Kulüp kimliği (ad, renk, forma)</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi kulübünde arma sayfasına kısa yol (GAME_DESIGN › Kulüp arması). */
function CrestLink() {
  return (
    <Link
      to="/club/crest"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Shield className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">Kulüp arması</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi kulübünde marş ve gol müziği sayfasına kısa yol (GAME_DESIGN › Ses ve müzik). */
function ClubSongsLink() {
  if (!isFeatureReady("clubSongs")) return null;
  return (
    <Link
      to="/club/songs"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Music className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">Marş ve gol müziği</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi kulübünde forma sayfasına kısa yol (GAME_DESIGN › Forma tasarımı). */
function KitsLink() {
  if (!isFeatureReady("kits")) return null;
  return (
    <Link
      to="/club/kits"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Shirt className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">Formalar</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/**
 * Kulübün iki forması vitrinde (yüklenen görsel varsa o; arka yüz görseli yüklendiyse ön yüzün
 * yanında). Admin yüklenen görselleri kaldırabilir.
 */
function KitsShowcaseCard({ club, isAdmin }: { club: Club; isAdmin: boolean }) {
  if (!isFeatureReady("kits")) return null;
  const kits = clubKits(club);
  return (
    <section
      aria-label="Formalar"
      className="mb-4 flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <h3 className="text-sm font-semibold">Formalar</h3>
      <div className="grid grid-cols-2 gap-3">
        {KIT_KINDS.map((kind) => {
          const back = kits[kind].backImageUrl;
          const size = back ? "size-[4.5rem]" : "size-24";
          return (
            <figure key={kind} className="flex flex-col items-center gap-1">
              <div className="flex items-center justify-center gap-1">
                <KitShowcase
                  kit={kits[kind]}
                  label={`${KIT_KIND_LABELS[kind]} forması`}
                  className={size}
                />
                {back && (
                  <img
                    src={back}
                    alt={`${KIT_KIND_LABELS[kind]} forması (arka)`}
                    className={cn("object-contain", size)}
                  />
                )}
              </div>
              <figcaption className="text-xs text-muted">
                {KIT_KIND_LABELS[kind]}
                {back && " (ön ve arka)"}
              </figcaption>
            </figure>
          );
        })}
      </div>
      {isAdmin &&
        KIT_KINDS.flatMap((kind) =>
          KIT_IMAGE_SIDES.filter((side) => kits[kind][kitImageField(side)]).map((side) => (
            <AdminKitImageRemove key={`${kind}-${side}`} clubId={club.id} kind={kind} side={side} />
          )),
        )}
    </section>
  );
}

/** Admin: yüklenen uygunsuz forma görselini (ön ya da arka yüz) gerekçeyle kaldırır (işlem kaydına düşer). */
function AdminKitImageRemove({
  clubId,
  kind,
  side,
}: {
  clubId: string;
  kind: KitKind;
  side: KitImageSide;
}) {
  const [reason, setReason] = useState("");
  const remove = useAdminRemoveKitImage();
  const ok = reason.trim().length >= ADMIN_REASON_MIN;
  const id = `kit-remove-reason-${kind}-${side}`;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) remove.mutate({ clubId, kind, side, reason: reason.trim() });
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {KIT_KIND_LABELS[kind]} forması {side === "back" ? "arka yüz " : ""}görselini kaldır (admin)
      </label>
      <Input
        id={id}
        placeholder="Gerekçe"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {remove.error && (
        <p role="alert" className="text-sm text-danger">
          Görsel kaldırılamadı.
        </p>
      )}
      <Button type="submit" variant="outline" disabled={remove.isPending}>
        Görseli kaldır
      </Button>
      {!ok && reason.length > 0 && (
        <p className="text-xs text-muted">En az {ADMIN_REASON_MIN} karakter.</p>
      )}
    </form>
  );
}

function MascotLink() {
  if (!isFeatureReady("mascot")) return null;
  return (
    <Link
      to="/club/mascot"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <PawPrint className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">Kulüp maskotu</span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Admin: yüklenen uygunsuz armayı gerekçeyle kaldırır (işlem kaydına düşer). */
function AdminCrestRemove({ clubId }: { clubId: string }) {
  const [reason, setReason] = useState("");
  const remove = useAdminRemoveCrest();
  const ok = reason.trim().length >= ADMIN_REASON_MIN;
  return (
    <form
      className="mb-4 flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) remove.mutate({ clubId, reason: reason.trim() });
      }}
    >
      <label htmlFor="crest-remove-reason" className="text-sm font-medium">
        Yüklenen armayı kaldır (admin)
      </label>
      <Input
        id="crest-remove-reason"
        placeholder="Gerekçe"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {remove.error && (
        <p role="alert" className="text-sm text-danger">
          Arma kaldırılamadı.
        </p>
      )}
      <Button type="submit" variant="outline" disabled={remove.isPending}>
        Armayı kaldır
      </Button>
      {!ok && reason.length > 0 && (
        <p className="text-xs text-muted">En az {ADMIN_REASON_MIN} karakter.</p>
      )}
    </form>
  );
}

function MuseumLink({ clubId, own = false }: { clubId: string; own?: boolean }) {
  const m = useClubMuseum(clubId);
  const titles = m.data?.trophies.filter((t) => t.kind === "league" || t.kind === "cup").length;
  return (
    <Link
      to={own ? "/museum" : `/clubs/${clubId}/museum`}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Landmark className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        Müze
        {titles !== undefined && (
          <span className="ml-2 font-semibold tabular-nums">{titles} şampiyonluk</span>
        )}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

function FacilitiesLink({ clubId, own = false }: { clubId: string; own?: boolean }) {
  const f = useClubFacilities(clubId);
  const building = f.data && (f.data.stadium.construction ?? f.data.academy.construction);
  return (
    <Link
      to={own ? "/facilities" : `/clubs/${clubId}/facilities`}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Building2 className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        Tesisler
        {f.data && (
          <span className="ml-2 font-semibold tabular-nums">
            Stadyum {f.data.stadium.level} · Altyapı {f.data.academy.level}
          </span>
        )}
        {building && <span className="ml-2 text-xs text-warning">inşaat</span>}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** PAF takımına kısa yol (her kulüpte; PAF kadroları herkese açık). */
function YouthLink({ clubId }: { clubId: string }) {
  const youth = useYouthSquad(clubId);
  return (
    <Link
      to={`/clubs/${clubId}/youth`}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
    >
      <Sprout className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="flex-1">
        PAF takım
        {youth.data && (
          <span className="ml-2 font-semibold tabular-nums">
            {youth.data.players.length} oyuncu
          </span>
        )}
      </span>
      <ChevronRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** Kendi oyuncunun kartının altı: taktik bağlantısı ve (21 yaş ve altıysa) PAF'a gönder. */
function OwnPlayerFooter({ clubId, player }: { clubId: string; player: PlayerPublic }) {
  const move = useMoveSquadPlayer();
  return (
    <div className="flex flex-col gap-2">
      <TacticLink />
      {player.age <= YOUTH_MAX_AGE &&
        (move.isSuccess ? (
          <p role="status" className="text-center text-sm text-success">
            PAF'a gönderildi.
          </p>
        ) : (
          <>
            <button
              type="button"
              disabled={move.isPending}
              onClick={() => move.mutate({ clubId, playerId: player.id, to: "youth" })}
              className="flex min-h-11 items-center justify-center rounded-md border border-border text-sm hover:bg-surface-2 disabled:opacity-50"
            >
              PAF'a gönder
            </button>
            {move.error && (
              <p role="alert" className="text-center text-sm text-danger">
                {move.error.message}
              </p>
            )}
          </>
        ))}
    </div>
  );
}

function ClubSponsorLine({ clubId }: { clubId: string }) {
  const sponsor = useSponsors().get(clubId);
  if (!sponsor) return null;
  return (
    <p className="truncate text-xs text-muted">
      Sponsor: <span className="font-semibold">{sponsor.brand}</span>
    </p>
  );
}

/** Kulüp sahibinin adı; menajer sayfasına bağlanır (GAME_DESIGN › Menajer sayfası). */
function OwnerName({ clubId, name }: { clubId: string; name: string | null }) {
  const managers = useManagers();
  if (!name) return <>Bot kulüp</>;
  const m = managers.data?.find((x) => x.manager.clubId === clubId);
  if (!m) return <>{name}</>;
  return (
    <Link to={`/managers/${m.manager.userId}`} className="underline">
      {name}
    </Link>
  );
}
