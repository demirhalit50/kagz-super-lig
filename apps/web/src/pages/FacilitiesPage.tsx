import {
  ApiRequestError,
  FACILITY_LABELS,
  FACILITY_MAX_LEVEL,
  type ClubFacilities,
  type Facility,
  type FacilityLevel,
} from "@kagz/shared";
import { Binoculars, Building2, ChevronDown, ChevronRight, Flag, Sprout } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, useParams } from "react-router";
import { FacilityArt } from "@/features/facilities/FacilityArt";
import { Button } from "@/components/ui/button";
import { HowItWorks } from "@/components/HowItWorks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClubFacilities, useClubs, useMe, useUpgradeFacility } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";

const DAY = 86_400_000;
const number = (n: number) => n.toLocaleString("tr-TR");
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });

export function upgradeErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "insufficient_funds") return "Kullanılabilir bütçen bu inşaata yetmiyor.";
    if (err.code === "under_construction") return "Bu tesiste zaten inşaat sürüyor.";
    if (err.code === "max_level") return "Tesis en üst seviyede.";
    if (err.status === 403) return "Yalnızca kendi tesislerini büyütebilirsin.";
  }
  return "İnşaat başlatılamadı. Biraz sonra tekrar dene.";
}

/**
 * Tesisler (GAME_DESIGN › Stadyum ve ekonomi): stadyum ve altyapı, 5'er seviye. `/facilities`
 * kendi kulübün (yükseltme), `/clubs/:clubId/facilities` başka kulüp (yalnızca görüntüleme).
 */
export function FacilitiesPage() {
  const { clubId: paramId } = useParams();
  const me = useMe();
  const ownClubId = me.data?.user?.clubId ?? undefined;
  const clubId = paramId ?? ownClubId;
  const isOwn = !!clubId && clubId === ownClubId;
  const facilities = useClubFacilities(clubId);
  const clubs = useClubs();
  const club = clubs.data?.find((c) => c.id === clubId);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{isOwn || !club ? "Tesisler" : `${club.name} tesisleri`}</PageTitle>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : facilities.isLoading ? (
        <LoadingList rows={2} />
      ) : facilities.error || !facilities.data ? (
        <ErrorBox error={facilities.error} />
      ) : (
        <FacilityList data={facilities.data} isOwn={isOwn} />
      )}
      {!isOwn && clubId && (
        <Link
          to={`/clubs/${clubId}`}
          className="inline-flex min-h-11 items-center self-start text-sm text-home underline-offset-4 hover:underline"
        >
          Kulüp sayfasına dön
        </Link>
      )}
    </div>
  );
}

function FacilityList({ data, isOwn }: { data: ClubFacilities; isOwn: boolean }) {
  // Seviyelerin inşaat süreleri (2. seviyeden 5.'ye); tesislerin üçünde aynı.
  const days = data.stadium.levels.slice(1).map((l) => l.constructionDays);
  const shortest = Math.min(...days);
  const longest = Math.max(...days);
  return (
    <>
      {isOwn && data.available !== null && (
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
          Kullanılabilir bütçe{" "}
          <strong className="tabular-nums">{formatMoney(data.available)}</strong>
        </p>
      )}
      <HowItWorks>
        <p>
          İnşaat bedeli başlarken peşin düşer; inşaat{" "}
          {shortest === longest ? shortest : `seviyeye göre ${shortest}–${longest}`} gün sürer ve
          iptal edilemez. Bu sürede eski seviye geçerlidir.
        </p>
        <p>Seviye arttıkça getiri azalır, bakım maliyeti artar.</p>
      </HowItWorks>
      <FacilityCard facility={data.stadium} data={data} isOwn={isOwn} />
      <FacilityCard facility={data.academy} data={data} isOwn={isOwn} />
      {data.scoutNetwork && <FacilityCard facility={data.scoutNetwork} data={data} isOwn={isOwn} />}
    </>
  );
}

function Pips({ level, building }: { level: number; building: number | null }) {
  return (
    <span className="flex gap-1" aria-hidden="true">
      {Array.from({ length: FACILITY_MAX_LEVEL }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-2 w-6 rounded-full",
            i < level ? "bg-home" : i + 1 === building ? "bg-warning" : "bg-surface-2",
          )}
        />
      ))}
    </span>
  );
}

/**
 * Seviyenin ana etkisi: stadyumda kapasite, altyapıda sezonluk genç sayısı, scout ağında haftalık
 * aday sayısı ve seviye kayması. Gençlerin kalitesi
 * (potansiyel, harika çocuk şansı) seviyeye değil yetenek avcısına bağlı (sunucu öyle hesaplar).
 */
function Effect({ l }: { l: FacilityLevel }) {
  if (l.capacity !== null) return <>{number(l.capacity)} koltuk</>;
  if (l.youth) {
    return <>avcıdan {l.youth.perSeason} genç/sezon</>;
  }
  if (l.shortlist) {
    const { candidates, levelShift } = l.shortlist;
    return (
      <>
        {candidates} aday/hafta
        {levelShift > 0 && <> · seviye +{levelShift.toLocaleString("tr-TR")}</>}
      </>
    );
  }
  return null;
}

const ICONS = { stadium: Building2, academy: Sprout, scoutNetwork: Binoculars } as const;

function FacilityCard({
  facility,
  data,
  isOwn,
}: {
  facility: Facility;
  data: ClubFacilities;
  isOwn: boolean;
}) {
  const upgrade = useUpgradeFacility(data.clubId);
  const [confirming, setConfirming] = useState(false);
  const label = FACILITY_LABELS[facility.kind];
  const cur = facility.levels[facility.level - 1]!;
  const next = facility.levels[facility.level];
  const c = facility.construction;
  const Icon = ICONS[facility.kind];
  const canAfford = next && data.available !== null && data.available >= next.upgradeCost;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-5 text-muted" aria-hidden />
          <span className="flex-1">{label}</span>
          <span className="text-sm font-normal text-muted tabular-nums">
            Seviye {facility.level} / {FACILITY_MAX_LEVEL}
          </span>
        </CardTitle>
        <Pips level={facility.level} building={c?.toLevel ?? null} />
        <FacilityArt kind={facility.kind} level={facility.level} building={!!c} className="mt-2" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <dl className="grid grid-cols-1 gap-1">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Şu an</dt>
            <dd className="text-right">
              <Effect l={cur} />
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Bakım</dt>
            <dd className="tabular-nums">{formatMoney(cur.upkeepPerSeason)} / sezon</dd>
          </div>
        </dl>

        {c ? (
          <Construction toLevel={c.toLevel} startedAt={c.startedAt} completesAt={c.completesAt} />
        ) : next ? (
          <div className="flex items-center gap-3 rounded-md bg-surface-2 p-3">
            <FacilityArt
              kind={facility.kind}
              level={next.level}
              className="w-24 shrink-0 bg-background"
            />
            <div className="min-w-0">
              <p className="font-medium">{next.level}. seviye</p>
              <p className="text-muted">
                <Effect l={next} />
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                Bedel {formatMoney(next.upgradeCost)} · bakım {formatMoney(next.upkeepPerSeason)} /
                sezon · inşaat {next.constructionDays} gün
              </p>
            </div>
          </div>
        ) : (
          <p className="text-muted">En üst seviyede.</p>
        )}

        <Gains facility={facility} building={!!c} />

        {isOwn && facility.kind === "stadium" && isFeatureReady("stadiumDecor") && (
          <Link
            to="/facilities/decor"
            className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 py-2 hover:bg-surface-2"
          >
            <Flag className="size-5 shrink-0 text-muted" aria-hidden />
            <span className="flex-1">Stadyumu süsle: pankart, pano, LED ve gösterişli süs</span>
            <ChevronRight className="size-4 text-muted" aria-hidden />
          </Link>
        )}

        {isOwn && next && !c && !confirming && (
          <>
            <Button
              className="h-11"
              disabled={!canAfford}
              onClick={() => {
                upgrade.reset();
                setConfirming(true);
              }}
            >
              {next.level}. seviyeye yükselt
            </Button>
            {!canAfford && (
              <p className="text-xs text-warning">Kullanılabilir bütçen bu inşaata yetmiyor.</p>
            )}
          </>
        )}
        {isOwn && next && !c && confirming && (
          <div
            role="alertdialog"
            aria-label={`${label} yükseltme onayı`}
            className="flex flex-col gap-3 rounded-lg border border-home/40 bg-home/10 p-3"
          >
            <p>
              <strong className="tabular-nums">{formatMoney(next.upgradeCost)}</strong> şimdi
              bütçenden düşer. İnşaat {next.constructionDays} gün sürer ve iptal edilemez.
              Bittiğinde bakım {formatMoney(next.upkeepPerSeason)} / sezon olur.
            </p>
            {upgrade.error && (
              <p role="alert" className="text-danger">
                {upgradeErrorMessage(upgrade.error)}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-11" onClick={() => setConfirming(false)}>
                Vazgeç
              </Button>
              <Button
                className="h-11"
                disabled={upgrade.isPending}
                onClick={() =>
                  upgrade.mutate(facility.kind, { onSuccess: () => setConfirming(false) })
                }
              >
                {upgrade.isPending ? "Başlatılıyor…" : "İnşaatı başlat"}
              </Button>
            </div>
          </div>
        )}

        <LevelTable facility={facility} />
      </CardContent>
    </Card>
  );
}

const fmtNum = (n: number, digits = 1) =>
  n.toLocaleString("tr-TR", { maximumFractionDigits: digits });

/**
 * "Geliştirince ne kazanırsın": bir sonraki seviyenin getirisi, sunucunun gönderdiği seviye
 * tablosundan hesaplanır (web sayı tutmaz). Kaynak: GAME_DESIGN › Stadyum ve ekonomi, PAF takım ve
 * altyapı, Scout ağı; sunucuda bilet geliri = 1. seviye dolu stadyum geliri × (kapasite / 1. seviye
 * kapasitesi) × doluluk, gelen genç `youth.intakeCount`, aday listeleri `facility.scoutNetwork`.
 */
function Gains({ facility, building }: { facility: Facility; building: boolean }) {
  const cur = facility.levels[facility.level - 1]!;
  const next = facility.levels[facility.level];
  const items: ReactNode[] = [];
  const target = next ?? cur;

  if (facility.kind === "stadium" && cur.capacity !== null && target.capacity !== null) {
    const base = facility.levels[0]!.capacity ?? cur.capacity;
    if (next && next.capacity !== null) {
      items.push(
        <>
          Kapasite {number(cur.capacity)} → <strong>{number(next.capacity)}</strong> koltuk.
        </>,
        <>
          Bilet geliri kapasiteyle orantılı: aynı dolulukta her iç saha maçında{" "}
          <strong>%{fmtNum((next.capacity / cur.capacity - 1) * 100, 0)}</strong> daha fazla (1.
          seviyenin ×{fmtNum(next.capacity / base)} katı).
        </>,
      );
    } else {
      items.push(
        <>
          {number(cur.capacity)} koltuk: bilet geliri 1. seviyenin ×{fmtNum(cur.capacity / base)}{" "}
          katı.
        </>,
      );
    }
    items.push(<>Doluluk form, rakibin gücü ve derbiye bağlı. Ev sahibi avantajı değişmez.</>);
  } else if (facility.kind === "academy" && cur.youth && target.youth) {
    if (next?.youth) {
      const gain = next.youth.perSeason - cur.youth.perSeason;
      const later = facility.levels.find(
        (l) => l.level > next.level && (l.youth?.perSeason ?? 0) > cur.youth!.perSeason,
      );
      items.push(
        gain > 0 ? (
          <>
            Avcının her sezon getirdiği genç {cur.youth.perSeason} →{" "}
            <strong>{next.youth.perSeason}</strong>.
          </>
        ) : (
          <>
            Avcının getirdiği genç sayısı bu seviyede değişmez ({cur.youth.perSeason}/sezon)
            {later ? `; ${later.level}. seviyede ${later.youth!.perSeason} olur` : ""}.
          </>
        ),
      );
    } else {
      items.push(<>Avcın her sezon {cur.youth.perSeason} genç getirir (en yüksek sayı).</>);
    }
    items.push(
      <>
        Gençlerin kalitesi (potansiyel, wonderkid ihtimali) tesise değil{" "}
        <Link to="/scout" className="text-foreground underline">
          yetenek avcına
        </Link>{" "}
        bağlı. Avcının gençlerinden sonra kadro eksikse daha zayıf dolgu gençlerle 15 kişiye
        tamamlanır; PAF en çok 15 kişidir.
      </>,
    );
  } else if (facility.kind === "scoutNetwork" && cur.shortlist && target.shortlist) {
    if (next?.shortlist) {
      const more = next.shortlist.candidates > cur.shortlist.candidates;
      items.push(
        more ? (
          <>
            Haftalık aday {cur.shortlist.candidates} → <strong>{next.shortlist.candidates}</strong>{" "}
            (antrenör, genç yetenek avcısı ve analist listelerinin her birinde).
          </>
        ) : (
          <>Haftalık aday sayısı değişmez ({cur.shortlist.candidates}).</>
        ),
        <>
          Adaylar daha iyi: seviyeleri ilk 11 gücünün +{fmtNum(cur.shortlist.levelShift)} yerine{" "}
          <strong>+{fmtNum(next.shortlist.levelShift)}</strong> üstüne kayar.
        </>,
      );
    } else {
      items.push(
        <>
          Her hafta {cur.shortlist.candidates} aday; seviyeleri ilk 11 gücünün +
          {fmtNum(cur.shortlist.levelShift)} üstünde.
        </>,
      );
    }
    items.push(
      <>
        Kayma antrenör ve analistte özellik ortalamasına, avcıda yeteneğe eklenir. Listeler{" "}
        <Link to="/coach" className="text-foreground underline">
          antrenör
        </Link>
        ,{" "}
        <Link to="/scout" className="text-foreground underline">
          avcı
        </Link>{" "}
        ve{" "}
        <Link to="/analyst" className="text-foreground underline">
          analist
        </Link>{" "}
        ekranlarında.
      </>,
    );
  }
  if (next) {
    items.push(
      <>
        Bakım {formatMoney(cur.upkeepPerSeason)} → {formatMoney(next.upkeepPerSeason)} / sezon.
      </>,
    );
  }
  if (items.length === 0) return null;
  const title = !next
    ? "Bu tesis ne kazandırıyor"
    : building
      ? "İnşaat bitince ne kazanırsın"
      : "Geliştirince ne kazanırsın";
  return (
    <section aria-label={title} className="rounded-md border border-border p-3">
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </section>
  );
}

function Construction({
  toLevel,
  startedAt,
  completesAt,
}: {
  toLevel: number;
  startedAt: string;
  completesAt: string;
}) {
  const start = Date.parse(startedAt);
  const end = Date.parse(completesAt);
  const now = Date.now();
  const pct = Math.min(100, Math.max(0, Math.round(((now - start) / (end - start)) * 100)));
  const days = Math.max(0, Math.ceil((end - now) / DAY));
  return (
    <div className="rounded-md border border-warning/40 bg-warning/10 p-3" role="status">
      <p className="font-medium">{toLevel}. seviye inşaatı sürüyor</p>
      <p className="text-xs text-muted">
        Bitiş {date(completesAt)} · {days} gün kaldı
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-label="İnşaat ilerlemesi"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full rounded-full bg-warning" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function LevelTable({ facility }: { facility: Facility }) {
  const effectLabel = {
    stadium: "Kapasite",
    academy: "Avcıdan genç",
    scoutNetwork: "Aday / hafta",
  }[facility.kind];
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm text-muted [&::-webkit-details-marker]:hidden">
        Tüm seviyeler
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <table
        className="w-full text-xs tabular-nums"
        aria-label={`${FACILITY_LABELS[facility.kind]} seviyeleri`}
      >
        <thead className="text-muted">
          <tr>
            <th className="py-1 text-left font-normal">Sv.</th>
            <th className="py-1 text-right font-normal">{effectLabel}</th>
            <th className="py-1 text-right font-normal">Bedel</th>
            <th className="py-1 text-right font-normal">Bakım</th>
          </tr>
        </thead>
        <tbody>
          {facility.levels.map((l) => (
            <tr
              key={l.level}
              className={cn("border-t border-border", l.level === facility.level && "text-home")}
            >
              <td className="py-1.5">{l.level}</td>
              <td className="py-1.5 text-right">
                {l.capacity !== null
                  ? number(l.capacity)
                  : l.youth
                    ? l.youth.perSeason
                    : (l.shortlist?.candidates ?? "–")}
              </td>
              <td className="py-1.5 text-right">
                {l.upgradeCost ? formatMoney(l.upgradeCost) : "–"}
              </td>
              <td className="py-1.5 text-right">{formatMoney(l.upkeepPerSeason)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
