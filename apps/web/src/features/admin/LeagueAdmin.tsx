import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  LEAGUE_RESET_CONFIRM,
  type DivisionMap,
  type Fixture,
  type LateJoinPreview,
  type SeasonReschedule,
} from "@kagz/shared";
import { Ban, CalendarClock, CalendarPlus, Eraser, Play, RotateCcw, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useAdmitJoiningClubs,
  useCancelSeason,
  useFixtures,
  useJoiningClubs,
  useSeasonReschedule,
  useSeasonReschedulePreview,
  useLeagueStructure,
  useResetLeague,
  useRestartSeason,
  useRunMatchday,
  useSeasonPlan,
  useStartSeason,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";
import { todayIstanbul } from "./admin-time";
import { SeasonDivisions, seasonDivisionsReady } from "./SeasonDivisions";
import { botsValid, SeasonStartFields } from "./SeasonStartFields";

type Sheet = "season" | "matchday" | "admit" | "reschedule" | "restart" | "cancel" | "reset";

const isOpen = (f: Fixture) => f.status !== "played" && f.status !== "cancelled";

/**
 * Sezon durumu ve lig işleri: maç gününü elle çalıştırma, yeni sezon başlatma; sezon sürerken ligi
 * yeniden başlatma ya da iptal etme (GAME_DESIGN › Ligi yeniden başlat, Ligi iptal et).
 */
export function LeagueAdmin() {
  const fixtures = useFixtures();
  const all = fixtures.data ?? [];
  const season = all[0]?.season ?? null;
  const played = all.filter((f) => f.status === "played").length;
  const cancelled = all.filter((f) => f.status === "cancelled").length;
  const next = all.find(isOpen);
  const inProgress = all.some(isOpen);

  const runMatchday = useRunMatchday();
  const startSeason = useStartSeason();
  const restart = useRestartSeason();
  const cancel = useCancelSeason();
  const reset = useResetLeague();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [startsOn, setStartsOn] = useState(todayIstanbul());
  const structure = useLeagueStructure();
  const [two, setTwo] = useState<boolean | null>(null);
  const [divisions, setDivisions] = useState<DivisionMap | null>(null);
  // Varsayılan: bu sezonun yapısı (iki lig oynanıyorsa iki lig).
  const twoLeagues = two ?? structure.data?.divisions.length === 2;
  const controls = isFeatureReady("seasonControls") && season !== null && inProgress;
  const close = () => setSheet(null);
  const joining = useJoiningClubs(controls);
  const admit = useAdmitJoiningClubs();
  const reschedulePreview = useSeasonReschedulePreview(controls);
  const reschedule = useSeasonReschedule();
  const moves = reschedulePreview.data;
  const rescheduleBlocked = reschedulePreview.isLoading
    ? "Takvim hesaplanıyor…"
    : !moves || (moves.movedMatchdays === 0 && moves.cupRoundsMoved === 0)
      ? "Kalan maçlar zaten bugünkü takvimde."
      : null;
  const waiting = joining.data?.clubs ?? [];
  // Düğme kapalıysa nedeni yazılır (GAME_DESIGN › Bekleyen kulüpleri lige al).
  const midSeason = joining.data?.midSeason ?? null;
  const admitBlocked = !joining.data
    ? "Bekleyen kulüpler yükleniyor…"
    : waiting.length === 0
      ? "Sırada bekleyen kulüp yok."
      : joining.data.started && !midSeason
        ? "Ligin kalan maçı yok: bekleyen kulüpler yeni sezonda girer."
        : null;
  // Yeni sezon: numara (varsayılan sıradaki) ve bot sayısı (varsayılan 0).
  const plan = useSeasonPlan(sheet === "season");
  const [seasonChoice, setSeasonChoice] = useState<number | null>(null);
  const [bots, setBots] = useState("0");
  const startNumber = seasonChoice ?? plan.data?.season ?? null;
  const openSeasonSheet = () => {
    setSeasonChoice(null);
    setBots("0");
    setSheet("season");
  };

  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(startsOn);
  const divisionFields = (
    <>
      <label className="flex flex-col gap-1 text-sm">
        İlk maç günü
        <input
          type="date"
          className={fieldClass}
          value={startsOn}
          onChange={(e) => setStartsOn(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted">
        Çift devreli fikstür bu günden itibaren maç günü saatlerine yerleştirilir.
      </p>
      <SeasonDivisions
        two={twoLeagues}
        onTwoChange={setTwo}
        value={divisions}
        onChange={setDivisions}
      />
    </>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-surface-2 p-2">
            <dt className="text-xs text-muted">Sezon</dt>
            <dd className="font-display text-lg font-bold">{season ?? "—"}</dd>
          </div>
          <div className="rounded-md bg-surface-2 p-2">
            <dt className="text-xs text-muted">Oynanan maç</dt>
            <dd className="font-display text-lg font-bold tabular-nums">
              {played} / {all.length}
            </dd>
          </div>
        </dl>
        {cancelled > 0 && <p className="text-muted">İptal edilen maç: {cancelled}</p>}
        {next && (
          <p className="text-muted">
            Sıradaki: {next.round}. hafta · {formatKickoff(next.scheduledAt)}
          </p>
        )}
        {runMatchday.isSuccess && (
          <p role="status" className="text-success">
            Maç günü kuyruğa alındı ({runMatchday.data.jobId}).
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSheet("matchday")}>
            <Play /> Maç gününü çalıştır
          </Button>
          <Button variant="outline" onClick={openSeasonSheet} disabled={inProgress}>
            <CalendarPlus /> Yeni sezon başlat
          </Button>
        </div>
        {inProgress && (
          <p className="text-xs text-muted">Yeni sezon, bu sezonun bütün maçları bitince açılır.</p>
        )}
        {controls && (
          <section
            aria-labelledby="league-joining"
            className="flex flex-col gap-2 rounded-lg border border-border p-3"
          >
            <h3 id="league-joining" className="font-semibold">
              Bekleyen kulüpler
            </h3>
            {waiting.length > 0 && (
              <p className="text-xs">Sırada bekleyen: {waiting.map((c) => c.name).join(", ")}</p>
            )}
            {waiting.length > 0 && midSeason && (
              <p className="text-xs text-muted">{lateJoinSummary(midSeason)}</p>
            )}
            <Button
              variant="outline"
              onClick={() => setSheet("admit")}
              disabled={admitBlocked !== null}
              className="self-start"
            >
              <UserPlus /> Bekleyen kulüpleri lige al
            </Button>
            {admitBlocked && <p className="text-xs text-muted">{admitBlocked}</p>}
          </section>
        )}
        {controls && (
          <section
            aria-labelledby="league-reschedule"
            className="flex flex-col gap-2 rounded-lg border border-border p-3"
          >
            <h3 id="league-reschedule" className="font-semibold">
              Takvim
            </h3>
            {moves && rescheduleBlocked === null && (
              <p className="text-xs text-muted">{rescheduleSummary(moves)}</p>
            )}
            <Button
              variant="outline"
              onClick={() => setSheet("reschedule")}
              disabled={rescheduleBlocked !== null}
              className="self-start"
            >
              <CalendarClock /> Kalan maçları yeni takvime taşı
            </Button>
            {rescheduleBlocked && <p className="text-xs text-muted">{rescheduleBlocked}</p>}
          </section>
        )}
        {controls && (
          <section
            aria-labelledby="league-danger"
            className="flex flex-col gap-2 rounded-lg border border-danger/40 p-3"
          >
            <h3 id="league-danger" className="font-semibold text-danger">
              Tehlikeli işlemler
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setSheet("restart")}>
                <RotateCcw /> Ligi yeniden başlat
              </Button>
              <Button variant="outline" onClick={() => setSheet("cancel")}>
                <Ban /> Ligi iptal et
              </Button>
            </div>
          </section>
        )}
        {isFeatureReady("leagueReset") && (
          <section
            aria-labelledby="league-reset"
            className="flex flex-col gap-2 rounded-lg border border-danger/40 p-3"
          >
            <h3 id="league-reset" className="font-semibold text-danger">
              Ligi baştan kur
            </h3>
            <p className="text-xs text-muted">
              Bütün sezonlar, oyuncular ve para silinir; kulüplerin adı, renkleri, arması ve maskotu
              kalır.
            </p>
            <Button variant="outline" onClick={() => setSheet("reset")} className="self-start">
              <Eraser /> Ligi sıfırla
            </Button>
          </section>
        )}
      </CardContent>

      {sheet === "matchday" && (
        <ActionSheet
          title="Maç gününü çalıştır"
          submitLabel="Çalıştır"
          submitting={runMatchday.isPending}
          error={adminErrorMessage(runMatchday.error)}
          onClose={close}
          onSubmit={() => runMatchday.mutate(undefined, { onSuccess: close })}
        >
          <p className="text-sm">
            Saati gelmiş ve henüz oynanmamış maçlar şimdi simüle edilir. Normalde bu iş zamanlanmış
            olarak kendiliğinden çalışır.
          </p>
        </ActionSheet>
      )}
      {sheet === "season" && (
        <ActionSheet
          title="Yeni sezon başlat"
          submitLabel="Başlat"
          submitting={startSeason.isPending}
          canSubmit={
            dateOk &&
            seasonDivisionsReady(twoLeagues, divisions) &&
            !!plan.data &&
            startNumber !== null &&
            (twoLeagues || botsValid(plan.data, bots))
          }
          error={adminErrorMessage(startSeason.error ?? plan.error)}
          onClose={close}
          onSubmit={() =>
            startNumber !== null &&
            startSeason.mutate(
              {
                startsOn,
                season: startNumber,
                bots: twoLeagues ? 0 : Number(bots),
                ...(twoLeagues && divisions ? { divisions } : {}),
              },
              { onSuccess: close },
            )
          }
        >
          {plan.data && startNumber !== null ? (
            <SeasonStartFields
              plan={plan.data}
              season={startNumber}
              onSeasonChange={setSeasonChoice}
              bots={bots}
              onBotsChange={setBots}
              twoLeagues={twoLeagues}
            />
          ) : (
            <p className="text-sm text-muted">Sezon bilgisi yükleniyor…</p>
          )}
          {divisionFields}
        </ActionSheet>
      )}
      {sheet === "admit" && season !== null && (
        <DangerSheet
          title="Bekleyen kulüpleri lige al"
          submitLabel="Lige al"
          confirmText={String(season)}
          submitting={admit.isPending}
          error={adminErrorMessage(admit.error)}
          onClose={close}
          onSubmit={(reason) => admit.mutate({ season, reason }, { onSuccess: close })}
        >
          {midSeason ? (
            <p className="rounded-md bg-surface-2 p-2 text-sm">
              Sırada bekleyen {waiting.length} kulüp ({waiting.map((c) => c.name).join(", ")}){" "}
              {season}. sezona girer. <strong>Oynanmış maçlar kalır</strong>, herkes yine herkesle
              iki kez oynar: maç günleri yerinde kalır, yeni kulübe yer açan maçlar ve sığmayan
              maçlar ek maç günlerine konur. {lateJoinSummary(midSeason)} Bütçeler, kadrolar ve
              transferler olduğu gibi kalır. İki lig varsa yeni kulüpler 1. Lig&apos;e girer.
            </p>
          ) : (
            <p className="rounded-md bg-surface-2 p-2 text-sm">
              Sırada bekleyen {waiting.length} kulüp ({waiting.map((c) => c.name).join(", ")}){" "}
              {season}. sezona girer ve <strong>fikstür yeniden dağıtılır</strong>: aynı başlangıç
              günü, aynı kura tuzu. Hiç maç oynanmadığı için sonuç silinmez; bütçeler, kadrolar ve
              transferler olduğu gibi kalır. Maçlara oynanmış açık iddialar iade edilir. İki lig
              varsa yeni kulüpler 1. Lig&apos;e girer.
            </p>
          )}
        </DangerSheet>
      )}
      {sheet === "reschedule" && season !== null && moves && (
        <DangerSheet
          title="Kalan maçları yeni takvime taşı"
          submitLabel="Taşı"
          confirmText={String(season)}
          submitting={reschedule.isPending}
          error={adminErrorMessage(reschedule.error)}
          onClose={close}
          onSubmit={(reason) => reschedule.mutate({ season, reason }, { onSuccess: close })}
        >
          <p className="rounded-md bg-surface-2 p-2 text-sm">
            {season}. sezonun kalan lig maçları bugünkü maç günü takvimine taşınır.{" "}
            <strong>Oynanmış ve kilitli maçlar yerinde kalır</strong>; maçlar aynı maçtır (taktikler
            ve iddialar kalır), yalnızca günü değişir. Devre arası korunur, kupa turları ve
            açılmamış kış transfer dönemi de kayar. {rescheduleSummary(moves)}
          </p>
        </DangerSheet>
      )}
      {sheet === "restart" && season !== null && (
        <DangerSheet
          title="Ligi yeniden başlat"
          submitLabel="Yeniden başlat"
          confirmText={String(season)}
          submitting={restart.isPending}
          extraOk={dateOk && seasonDivisionsReady(twoLeagues, divisions)}
          error={adminErrorMessage(restart.error)}
          onClose={close}
          onSubmit={(reason) =>
            restart.mutate(
              {
                season,
                startsOn,
                reason,
                ...(twoLeagues && divisions ? { divisions } : {}),
              },
              { onSuccess: close },
            )
          }
        >
          <p className="rounded-md bg-danger/10 p-2 text-sm">
            {season}. sezonun <strong>bütün sonuçları ve puan tablosu silinir</strong>; sezon yeni
            fikstürle baştan başlar. Kadrolar, bütçeler, transferler ve oyuncu gelişimi olduğu gibi
            kalır. Sırada bekleyen yeni kulüpler de yeni fikstüre girer.
          </p>
          {divisionFields}
        </DangerSheet>
      )}
      {sheet === "cancel" && season !== null && (
        <DangerSheet
          title="Ligi iptal et"
          submitLabel="Ligi iptal et"
          confirmText={String(season)}
          submitting={cancel.isPending}
          error={adminErrorMessage(cancel.error)}
          onClose={close}
          onSubmit={(reason) => cancel.mutate({ season, reason }, { onSuccess: close })}
        >
          <p className="rounded-md bg-danger/10 p-2 text-sm">
            Kalan bütün maçlar iptal edilir ve {season}. sezon <strong>şampiyonsuz</strong> kapanır:
            küme düşme, ödül töreni ve sezon sonu ödemesi olmaz. Oynanmış maçların sonuçları kayıtta
            kalır. Sırada bekleyen yeni kulüpler sonraki sezona katılır. Açılmamış transfer
            dönemleri silinir (o döneme konan oyuncular kulübünde kalır). Yeni sezon başlatılana
            kadar lig ara dönemde olur: maç yok, kulüpler adını, renklerini, armasını ve maskotunu
            sınırsız değiştirebilir.
          </p>
        </DangerSheet>
      )}
      {sheet === "reset" && (
        <DangerSheet
          title="Ligi sıfırla"
          submitLabel="Ligi sıfırla"
          confirmText={LEAGUE_RESET_CONFIRM}
          confirmLabel={`Onaylamak için ${LEAGUE_RESET_CONFIRM} yaz`}
          submitting={reset.isPending}
          error={adminErrorMessage(reset.error)}
          onClose={close}
          onSubmit={(reason) => reset.mutate(reason, { onSuccess: close })}
        >
          <div className="flex flex-col gap-2 rounded-md bg-danger/10 p-2 text-sm">
            <p>
              <strong>Geri alınamaz.</strong> Lig ilk günkü gibi baştan kurulur:
            </p>
            <ul className="list-disc pl-5">
              <li>
                Silinir: bütün sezonlar, maçlar, kupa, ödüller, müze, haberler; bütün oyuncular,
                antrenörler ve yetenek avcıları; taktikler, transferler, bütçe; iddialar ve troller;
                bot kulüpler.
              </li>
              <li>
                Başa döner: tesisler ve stadyum, bütçe (açılış bütçesi), jetonlar (başlangıç
                miktarı); her kulübe eşit güçte yeni bir kadro gelir.
              </li>
              <li>
                Kalır: hesaplar ve menajerlerin kulüpleri; kulüp adı, kısaltma, renkler, forma,
                stadyum adı, arma, maskot, slogan; kara marketten alınanlar; ayarlar ve işlem kaydı.
              </li>
            </ul>
            <p>
              Sezonu başlatana kadar ara dönem: transfer dönemi hemen açılır ve sen 1. sezonu
              başlatana kadar açık kalır; menajerler kulüp adını, renkleri, formayı, armayı ve
              maskotu sınırsız değiştirir.
            </p>
          </div>
        </DangerSheet>
      )}
      {reset.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          Lig sıfırlandı: {reset.data.clubs} kulüp kaldı, {reset.data.deletedBots} bot silindi.
          Transfer dönemi açıldı; hazır olunca 1. sezonu başlat.
        </p>
      )}
      {startSeason.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          {startSeason.data.season}. sezon başladı: {startSeason.data.fixtureCount} maç.
        </p>
      )}
      {admit.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          {admit.data.midSeason
            ? `${admit.data.joined} kulüp ${admit.data.season}. sezona alındı: ${admit.data.fixtureCount} lig maçı eklendi, ${admit.data.midSeason.extraMatchdays} ek maç günü. Ligin son maçı ${formatKickoff(admit.data.midSeason.endsAt)}.`
            : `${admit.data.joined} kulüp ${admit.data.season}. sezona alındı: fikstür yeniden dağıtıldı (${admit.data.fixtureCount} lig maçı).`}
        </p>
      )}
      {restart.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          {restart.data.season}. sezon yeniden başladı: {restart.data.fixtureCount} maç.
        </p>
      )}
      {cancel.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          {cancel.data.season}. sezon iptal edildi: {cancel.data.cancelledCount} maç iptal.
        </p>
      )}
    </Card>
  );
}

/** Geri dönüşü olmayan lig işlemi: gerekçe ve onay metnini (sezon numarası ya da kelime) ister. */
function DangerSheet({
  title,
  submitLabel,
  confirmText,
  confirmLabel = `Onaylamak için sezon numarasını yaz: ${confirmText}`,
  submitting,
  extraOk = true,
  error,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  submitLabel: string;
  confirmText: string;
  confirmLabel?: string;
  submitting: boolean;
  extraOk?: boolean;
  error: string | null;
  onSubmit: (reason: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const ok = extraOk && reason.trim().length >= ADMIN_REASON_MIN && typed.trim() === confirmText;
  return (
    <ActionSheet
      title={title}
      submitLabel={submitLabel}
      submitting={submitting}
      canSubmit={ok}
      error={error}
      onClose={onClose}
      onSubmit={() => onSubmit(reason.trim())}
    >
      {children}
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {confirmLabel}
        <input
          inputMode={/^d+$/.test(confirmText) ? "numeric" : "text"}
          autoCapitalize="characters"
          className={fieldClass}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
    </ActionSheet>
  );
}

/** Sezon ortasında lige almanın özeti (GAME_DESIGN › Bekleyen kulüpleri lige al). */
function rescheduleSummary(p: SeasonReschedule): string {
  const cup = p.cupRoundsMoved > 0 ? ` ${p.cupRoundsMoved} kupa turu kayar.` : "";
  const friendly =
    p.friendlyClashes > 0
      ? ` ${p.friendlyClashes} dostluk maçı yeni lig günlerine 2 saatten yakın kalır (taşınmaz).`
      : "";
  return `İlk ${p.keptMatchdays} maç günü yerinde kalır; ${p.movedMatchdays} maç gününün (${p.moved} maç) günü değişir. Ligin son maçı ${formatKickoff(p.previousEndsAt)} yerine ${formatKickoff(p.endsAt)}.${cup}${friendly}`;
}

function lateJoinSummary(p: LateJoinPreview): string {
  const cup =
    p.cup === "redraw"
      ? "Kupa kurası yeni kulüplerle yeniden çekilir."
      : p.cup === "excluded"
        ? "Kupanın 1. turu başladığı için yeni kulüpler bu sezon kupaya giremez."
        : "";
  const end =
    p.extendedMatchdays > 0
      ? `Sezon uzar: ligin son maçı ${formatKickoff(p.previousEndsAt)} yerine ${formatKickoff(p.endsAt)}.`
      : `Sezon sonu değişmez (${formatKickoff(p.endsAt)}).`;
  return `İlk ${p.playedRounds} hafta yerinde kalır; ${p.added} maç eklenir, ${p.moved} maçın günü değişir, ${p.extraMatchdays} ek maç günü açılır. ${end} ${cup}`.trim();
}
