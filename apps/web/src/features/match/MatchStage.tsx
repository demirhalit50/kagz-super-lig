import { liveRatings } from "@kagz/engine/ratings";
import {
  PITCH_WIDTH,
  formatMatchMinute,
  matchPeriods,
  shotReadings,
  toShotSpeedEvent,
  type ConditionSample,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type ShotPowers,
  type Side,
} from "@kagz/shared";
import {
  BarChart3,
  LayoutGrid,
  ListOrdered,
  MessageSquareText,
  Sparkles,
  Star,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { MascotView } from "@/components/Mascot";
import {
  useCrowdChants,
  useCrowdTension,
  useEventCues,
  useMatchSongs,
  useMatchSoundscape,
} from "@/features/audio/hooks";
import { MatchSoundButton } from "@/features/audio/MatchSoundButton";
import { formatMinute } from "@/lib/format";
import { cn } from "@/lib/utils";
import { describeEvent } from "./commentary";
import { BroadcastDesk, type CoachPanels } from "./BroadcastDesk";
import { MatchPitch3D } from "./MatchPitch3D";
import { crowdTension } from "./crowd-tension";
import { ConditionPanel } from "./ConditionPanel";
import { FormationPanel } from "./FormationPanel";
import { LiveRatingsPanel } from "./LiveRatingsPanel";
import { PickedPlayer } from "./PickedPlayer";
import { Pitch, StandMascotContext, type PitchSlot } from "./Pitch";
import { PressureChart } from "./PressureChart";
import { StatBar } from "./StatBar";
import {
  ballCarrier,
  BALL_TRAIL_SECONDS,
  ballTrail,
  computeLiveStats,
  computePressure,
  conditionAt,
  eventCountAt,
  HALF_TIME_BANNER_SECONDS,
  bookedIds,
  interpolateFrame,
  lineupsAt,
  cornerBusy,
  frameTime,
  mirrorFrame,
  mirrorTrail,
  sidesSwapped,
  sentOffIds,
  withoutSentOff,
} from "./replay";
import { goalMoment } from "./moments";
import { lineupNames } from "./report";
import { GoalOverlay, MomentBanner } from "./StageMoments";
import { useStageLayout } from "./useStageLayout";
import { ScoreBug } from "./ScoreBug";
import { RoundTicker } from "./RoundTicker";
import { useStageMoment } from "./useStageMoment";
import { ReportBug } from "./ReportBug";
import { ShotStrip } from "./ShotStrip";
import { useShotStrip } from "./useShotStrip";
import { MatchDecorContext } from "@/features/stadium-decor/context";

const PANEL_TABS = [
  { id: "feed", label: "Anlatım" },
  { id: "stats", label: "İstatistik" },
  { id: "condition", label: "Kadrolar" },
  { id: "shape", label: "Diziliş" },
  { id: "ratings", label: "Puanlar" },
] as const;
type PanelId = (typeof PANEL_TABS)[number]["id"];

/** Çekmece düzeninde (dar telefon) panel düğmelerinin simgeleri. */
const PANEL_ICONS: Record<PanelId | "extra", LucideIcon> = {
  feed: MessageSquareText,
  stats: BarChart3,
  condition: Users,
  shape: LayoutGrid,
  ratings: Star,
  extra: ListOrdered,
};

/** 90 dakikanın 5 dakikalık dilim sayısı (canlıda olaylar eksikken baskı grafiği genişliği). */
const FULL_MATCH_SLICES = 18;

export interface MatchStageProps {
  events: MatchEvent[];
  lineups: MatchLineups | null;
  frames: PositionFrame[];
  interval: number;
  /** Maç saati (saniye). */
  t: number;
  /** Gol duraklamasında "GOL!" yazısı gösterilir. */
  goalHold: boolean;
  /** Maç akıyor mu (tekrar oynuyor ya da canlı yayın sürüyor): tribün sesi ve olay sesleri. */
  playing?: boolean;
  condition?: ConditionSample[];
  homeName: string;
  awayName: string;
  /** Saha hazır değilken gösterilecek yazı (ör. "Maç yükleniyor…"). */
  overlay?: string | null;
  /** Sahanın üstünü kaplayan sahne (penaltı atışları). */
  scene?: ReactNode;
  /** Oynatma ya da canlı kontrolleri (skor ve sahanın altında). */
  controls: ReactNode;
  /** Skorun yanında küçük etiket (ör. "CANLI"). */
  badge?: ReactNode;
  /** Yapay zeka spiker anlatımı (olay seq → metin). Yoksa yalnızca kısa anlatım. */
  aiCommentary?: AiCommentary | null;
  /** Oyuncuların gücü (MY; oyuncu id → değer). Kadrolar panelinde adın yanında gösterilir. */
  abilities?: ReadonlyMap<string, number>;
  /** Oyuncuların vuruş gücü (`MatchDetail.shotPowers`): golden sonraki şut hızı şeridi. */
  shotPowers?: ShotPowers;
  /** İki kulüp: marşları ve gol müzikleri çalar (GAME_DESIGN › Ses ve müzik). */
  homeClubId?: string;
  /** Verilirse sahanın yanında "Hata bildir" düğmesi görünür. */
  fixtureId?: string;
  awayClubId?: string;
  /** "Diziliş" panelinde ilk gösterilecek takım (menajere rakibi). */
  shapeSide?: Side;
  /** Tekrarda kullanıcı zaman çubuğuyla atladıkça değişir: aradaki olaylar seslendirilmez. */
  seekKey?: number;
  coach?: CoachPanels;
  /** Ek panel sekmesi (canlı maçta "Skorlar": diğer maçlar ve canlı puan durumu). */
  extraPanel?: { label: string; content: ReactNode };
}

export interface AiCommentary {
  author: string;
  lines: ReadonlyMap<number, string>;
}

/**
 * Maç ekranının ortak gövdesi: skor tabelası, 3D veya 2D saha, gol yazısı ve sekmeli paneller (anlatım;
 * topa sahip olma, xG, baskı grafiği; kondisyon). Saati dışarıdan alır: tekrar (`MatchViewer`) ve
 * canlı yayın (`LiveMatchViewer`) aynı gövdeyi kullanır. Geniş alanda saha solda, paneller sağda.
 */
export function MatchStage({
  events,
  lineups,
  frames,
  interval,
  t,
  goalHold,
  playing = false,
  condition: conditionSamples,
  homeName,
  awayName,
  overlay,
  scene,
  controls,
  badge,
  aiCommentary,
  abilities,
  shotPowers,
  homeClubId,
  fixtureId,
  awayClubId,
  shapeSide,
  coach,
  extraPanel,
  seekKey,
}: MatchStageProps) {
  const [show3D, setShow3D] = useState(
    () =>
      typeof WebGL2RenderingContext !== "undefined" ||
      typeof CanvasRenderingContext2D !== "undefined",
  );
  const [failed, setFailed] = useState(false);
  // Maçın donmuş stadyum süsleri: 3D sahneye iletilir.
  const decor = useContext(MatchDecorContext);
  const fallback = useCallback(() => {
    setFailed(true);
    setShow3D(false);
  }, []);
  const [useAi, setUseAi] = useState(true);
  const ai = useAi ? aiCommentary : null;
  // Devre sınırları (eklenen süre): saat "45+2" gibi gösterilir; ikinci yarıda takımlar yer değiştirir.
  const periods = useMemo(() => matchPeriods(events), [events]);
  const swapped = sidesSwapped(t, periods);
  const frame = useMemo(() => {
    const f = interpolateFrame(frames, frameTime(t, periods, interval), interval);
    return f && swapped ? mirrorFrame(f) : f;
  }, [frames, t, interval, swapped, periods]);
  // Topun son birkaç saniyedeki yolu: pasın ve şutun yönü sahada okunur. İz devre sınırını aşmaz
  // (yer değiştirmeden önceki yol çevrilmiş sahada yanlış yerde kalırdı).
  const trail = useMemo(() => {
    const now = frameTime(t, periods, interval);
    let since = 0;
    for (const b of [periods.firstHalfEnd, periods.secondHalfEnd]) {
      if (b !== null && b < now) since = Math.max(since, b + interval);
    }
    const seconds = Math.min(BALL_TRAIL_SECONDS, Math.max(0, now - since));
    const points = ballTrail(frames, now, interval, seconds);
    return swapped ? mirrorTrail(points) : points;
  }, [frames, t, interval, swapped, periods]);

  // Olaya bağlı her şey yalnızca yeni bir olay gerçekleştiğinde yeniden hesaplanır.
  const count = eventCountAt(events, t);
  // Ses (GAME_DESIGN › Ses ve müzik): ekran açıkken menü müziği susar; maç akarken tribün.
  useMatchSoundscape(playing);
  const songs = useMatchSongs(homeClubId, awayClubId);
  useEventCues(events, count, t, playing, songs, seekKey);
  useCrowdChants(songs, playing);
  useCrowdTension(() => crowdTension(frames, interval, events, count, t), playing);
  const countT = count > 0 ? events[count - 1]!.t : 0;
  const live = useMemo(() => computeLiveStats(events, countT), [events, countT]);
  // Oyuncu değişikliklerinden sonra sahadaki dizilim (saha, top kimde, kondisyon).
  const onPitch = useMemo(() => lineupsAt(lineups, events, count), [lineups, events, count]);
  const carrier = useMemo(() => ballCarrier(events, count, onPitch), [events, count, onPitch]);
  // Kırmızı kart görenler: sahadan kalkar, Kadrolar ve Diziliş panellerinde görünmez.
  const sentOff = useMemo(() => sentOffIds(events, count), [events, count]);
  const playing11 = useMemo(() => withoutSentOff(onPitch, sentOff), [onPitch, sentOff]);
  const booked = useMemo(() => bookedIds(events, count), [events, count]);
  // İkinci yarının başında kısa bir "Devre arası" yazısı: takımlar yer değiştirdi.
  const halfTimeBanner =
    periods.firstHalfEnd !== null &&
    t > periods.firstHalfEnd &&
    t - periods.firstHalfEnd < HALF_TIME_BANNER_SECONDS;

  // Telefonun yatay sahnesinde saha bütün yüksekliği alır; paneller yanda ya da çekmecede.
  const rootRef = useRef<HTMLDivElement>(null);
  const layout = useStageLayout(rootRef);
  const drawer = layout.mode === "drawer";
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    if (!drawer || !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, drawerOpen]);

  const [panel, setPanel] = useState<PanelId | "extra">("feed");
  const openPanel = (id: PanelId | "extra") => {
    setPanel(id);
    setDrawerOpen(true);
  };
  const tabs: readonly { id: PanelId | "extra"; label: string }[] = extraPanel
    ? [...PANEL_TABS, { id: "extra", label: extraPanel.label }]
    : PANEL_TABS;
  const fullPressure = useMemo(() => computePressure(events), [events]);
  const pressureMax = useMemo(
    () => Math.max(1, ...fullPressure.map((s) => Math.max(s.home, s.away))),
    [fullPressure],
  );
  const pressure = useMemo(() => computePressure(events, countT), [events, countT]);
  const conditionMinute = Math.floor(t / 60);
  const condition = useMemo(
    () => conditionAt(conditionSamples, conditionMinute * 60),
    [conditionSamples, conditionMinute],
  );

  const names = useMemo(() => lineupNames(lineups), [lineups]);

  // Sahada dokunulan oyuncu: oyuncuya bağlı tutulur, oyundan çıkınca kart kapanır.
  const [picked, setPicked] = useState<{
    side: Side;
    playerId: string;
    portrait?: string;
    /** Kart, dokunulduğu an oyuncunun olmadığı yarıda açılır (sonra yer değiştirmez). */
    placement: "top" | "bottom";
  } | null>(null);
  const pickedSlot = useMemo((): PitchSlot | null => {
    if (!picked || !onPitch || sentOff.has(picked.playerId)) return null;
    const slot = onPitch[picked.side].findIndex((p) => p.playerId === picked.playerId);
    return slot >= 0 ? { side: picked.side, slot } : null;
  }, [picked, onPitch, sentOff]);
  const pickedEntry = pickedSlot ? onPitch?.[pickedSlot.side][pickedSlot.slot] : undefined;

  // Canlı puan: yalnızca açılmış olaylardan; panel ya da oyuncu kartı açıkken hesaplanır.
  const revealed = useMemo(() => events.slice(0, count), [events, count]);
  const showRatings = panel === "ratings" || pickedSlot !== null;
  const ratings = useMemo(
    () => (showRatings && lineups ? liveRatings(revealed, lineups) : null),
    [showRatings, lineups, revealed],
  );
  const pickedRating =
    ratings && pickedSlot && pickedEntry
      ? (ratings[pickedSlot.side].find((r) => r.playerId === pickedEntry.playerId)?.rating ?? null)
      : undefined;
  const onPick = useCallback(
    ({ side, slot }: PitchSlot, portrait?: string) => {
      const id = onPitch?.[side][slot]?.playerId;
      if (!id || sentOff.has(id)) return;
      const y = frame?.[side][slot * 2 + 1] ?? 0;
      const placement = y > PITCH_WIDTH / 2 ? "top" : "bottom";
      setPicked((cur) =>
        cur?.playerId === id ? null : { side, playerId: id, placement, portrait },
      );
    },
    [onPitch, frame, sentOff],
  );

  const feed = useMemo(() => {
    const name = (id: string | null) => (id ? (names.get(id) ?? "?") : "");
    const team = (s: MatchEvent["side"]) =>
      s === "home" ? homeName : s === "away" ? awayName : "";
    const out: { e: MatchEvent; text: string; isAi: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const e = events[i]!;
      const aiText = ai?.lines.get(e.seq);
      const text = aiText ?? describeEvent(e, name, team, events[i - 1]);
      if (text) out.push({ e, text, isAi: !!aiText });
    }
    return out.reverse();
  }, [events, count, names, homeName, awayName, ai]);

  // Gol duraklamasında gol kartı; öbür olaylarda (kart, penaltı, sakatlık …) kısa bir şerit.
  const goal = useMemo(
    () => (goalHold ? goalMoment(events, count, lineups) : null),
    [goalHold, events, count, lineups],
  );
  const moment = useStageMoment(events, count, playing, lineups, seekKey);
  // Golden (gol kartı kalkınca) ve sert kurtarıştan sonra şutun hızı ve mesafesi.
  const shots = useMemo(
    () =>
      new Map(shotReadings(events.map(toShotSpeedEvent), shotPowers).map((r) => [r.outcomeSeq, r])),
    [events, shotPowers],
  );
  const strip = useShotStrip(shots, (i) => events[i]?.seq, count, playing, goalHold, seekKey);

  const field2D = (
    <>
      <Pitch
        frame={frame}
        lineups={onPitch}
        carrier={carrier}
        sentOff={sentOff}
        booked={booked}
        trail={trail}
        picked={pickedSlot}
        onPick={lineups ? onPick : undefined}
        className="match-wide:h-full match-wide:w-auto match-wide:max-w-full"
      />
      <StandMascot faded={cornerBusy(frame)} />
    </>
  );
  // Sahanın köşeleri dolu (skor, kamera, oyuncu adı, mini harita): ses düğmesi görünüm düğmesinin yanında.
  const switchView = (
    <div className="flex shrink-0 items-center gap-1">
      <MatchSoundButton className="rounded-lg" />
      {fixtureId && (
        <ReportBug
          fixtureId={fixtureId}
          second={t}
          minute={formatMinute(t, periods)}
          view={show3D ? "3d" : "2d"}
        />
      )}
      <button
        disabled={!frame}
        type="button"
        aria-label={show3D ? "2D Saha" : "3D Saha"}
        onClick={() => {
          setShow3D(!show3D);
          setFailed(false);
          setPicked(null);
        }}
        className="mr-1 flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-cyan-400/50 bg-slate-950 px-2 text-xs font-bold text-cyan-300 disabled:opacity-50"
      >
        {show3D ? "2D Saha" : "3D Saha"}
      </button>
    </div>
  );
  const pitchArea = (
    <div className="relative flex min-h-0 items-center justify-center match-wide:flex-1">
      {show3D && frame ? (
        <MatchPitch3D
          homeClubId={homeClubId}
          awayClubId={awayClubId}
          homeName={homeName}
          awayName={awayName}
          frame={frame}
          events={events}
          frames={frames}
          interval={interval}
          t={t}
          swapped={swapped}
          initial={lineups}
          condition={condition}
          lineups={onPitch}
          carrier={carrier}
          sentOff={sentOff}
          onPick={onPick}
          onFail={fallback}
          loadingField={field2D}
          decor={decor}
        />
      ) : (
        field2D
      )}
      {show3D && fixtureId && extraPanel && (
        <RoundTicker
          key={fixtureId}
          fixtureId={fixtureId}
          hidden={!!(overlay || halfTimeBanner || goal || pickedSlot)}
        />
      )}
      <ScoreBug
        homeClubId={homeClubId}
        awayClubId={awayClubId}
        homeName={homeName}
        awayName={awayName}
        score={live.score}
        minute={formatMinute(t, periods)}
        badge={badge}
        compact={layout.mode !== "tall"}
      />
      {failed && (
        <p
          role="status"
          className="pointer-events-none absolute top-1 rounded bg-slate-950/90 px-2 py-1 text-xs text-amber-200"
        >
          3D görüntü alınamadı. Maç 2D sahada devam ediyor.
        </p>
      )}
      {pickedSlot && pickedEntry && (
        <PickedPlayer
          entry={pickedEntry}
          side={pickedSlot.side}
          placement={picked!.placement}
          portrait={picked!.portrait}
          condition={condition?.[pickedSlot.side][pickedSlot.slot]}
          matchRating={pickedRating}
          onClose={() => setPicked(null)}
        />
      )}
      {overlay && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 p-4 text-center text-sm text-muted">
          {overlay}
        </div>
      )}
      {halfTimeBanner && !goal && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-background/40"
        >
          <span className="font-display text-3xl font-bold tracking-wide drop-shadow">
            Devre arası
          </span>
          <span className="mt-1 text-sm font-semibold">
            İkinci yarı başlıyor: takımlar yer değiştirdi.
          </span>
        </div>
      )}
      {strip && !overlay && !halfTimeBanner && !pickedSlot && (
        <ShotStrip
          key={strip.outcomeSeq}
          shot={strip}
          player={names.get(strip.playerId) ?? "?"}
          over3D={show3D && !!frame}
        />
      )}
      {goal ? (
        <GoalOverlay goal={goal} score={live.score} homeName={homeName} awayName={awayName} />
      ) : (
        moment &&
        !overlay && (
          <MomentBanner
            key={moment.seq}
            moment={moment}
            teamName={moment.side === "home" ? homeName : awayName}
            placement={pickedSlot && picked?.placement === "top" ? "bottom" : "top"}
          />
        )
      )}
      {scene && <div className="absolute inset-0 z-20">{scene}</div>}
    </div>
  );
  const tabList = (
    <div
      role="tablist"
      aria-label="Maç panelleri"
      className={cn(
        "flex overflow-x-auto border-b border-border [scrollbar-width:none]",
        drawer && "min-w-0 flex-1",
      )}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={panel === tab.id}
          aria-controls={`panel-${tab.id}`}
          onClick={() => setPanel(tab.id)}
          className={cn(
            "min-h-11 shrink-0 grow border-b-2 px-2 text-sm font-semibold whitespace-nowrap match-wide:px-1 match-wide:text-xs match-wide:max-lg:px-0.5 match-wide:max-lg:text-[11px] match-wide:max-lg:tracking-tight",
            panel === tab.id ? "border-home text-foreground" : "border-transparent text-muted",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
  const panelBody = (
    <div
      key={panel}
      role={layout.mode === "tall" ? undefined : "tabpanel"}
      id={`panel-${panel}`}
      aria-labelledby={layout.mode === "tall" ? undefined : `tab-${panel}`}
      className="max-h-80 min-h-0 overflow-y-auto match-wide:max-h-none match-wide:flex-1"
    >
      {panel === "feed" && aiCommentary && (
        <div
          role="radiogroup"
          aria-label="Anlatım türü"
          className="sticky top-0 z-10 flex gap-1 border-b border-border bg-surface p-1"
        >
          {(
            [
              [true, aiCommentary.author],
              [false, "Kısa anlatım"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={useAi === value}
              onClick={() => setUseAi(value)}
              className={cn(
                "inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium",
                useAi === value ? "bg-surface-2 text-foreground" : "text-muted",
              )}
            >
              {value && <Sparkles className="size-3.5" aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      )}
      {panel === "feed" && (
        <ol>
          {feed.length === 0 && <li className="px-3 py-3 text-sm text-muted">Maç başlamadı.</li>}
          {feed.map(({ e, text, isAi }) => (
            <li
              key={e.seq}
              className={cn(
                "flex gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-0",
                e.type === "goal" && "bg-success/10 font-semibold",
              )}
            >
              <span className="w-10 shrink-0 text-right text-muted tabular-nums">
                {formatMatchMinute(e)}
              </span>
              <span
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  e.side === "home" ? "bg-home" : e.side === "away" ? "bg-away" : "bg-muted",
                )}
              />
              <span>
                {text}
                {isAi && <span className="sr-only"> (yapay zeka)</span>}
              </span>
            </li>
          ))}
        </ol>
      )}

      {panel === "stats" && (
        <div className="grid gap-3 p-3 text-xs">
          <div className="flex justify-between gap-2 font-bold">
            <span className="truncate text-home">{homeName}</span>
            <span className="truncate text-away">{awayName}</span>
          </div>
          <StatBar
            label="Topa sahip olma"
            home={live.possession.home}
            away={live.possession.away}
            suffix="%"
          />
          <StatBar label="xG" home={live.xg.home} away={live.xg.away} />
          <StatBar label="Şut" home={live.shots.home} away={live.shots.away} />
          <StatBar label="Ofsayt" home={live.offsides.home} away={live.offsides.away} />
          <StatBar label="Korner" home={live.corners.home} away={live.corners.away} />
          <PressureChart
            slices={pressure}
            totalSlices={Math.max(fullPressure.length, FULL_MATCH_SLICES)}
            max={pressureMax}
          />
          {feed[0] && (
            <p className="rounded-lg bg-surface-2 p-3 leading-relaxed">
              <b className="mr-2 text-teal-300">{formatMatchMinute(feed[0].e)}</b>
              {feed[0].text}
            </p>
          )}
        </div>
      )}

      {panel === "condition" && (
        <ConditionPanel
          sample={condition}
          lineups={playing11}
          abilities={abilities}
          homeName={homeName}
          awayName={awayName}
        />
      )}

      {panel === "shape" && (
        <FormationPanel
          lineups={lineups}
          onPitch={playing11}
          abilities={abilities}
          homeName={homeName}
          awayName={awayName}
          initialSide={shapeSide}
        />
      )}

      {panel === "ratings" && (
        <LiveRatingsPanel
          ratings={ratings}
          events={revealed}
          lineups={lineups}
          homeName={homeName}
          awayName={awayName}
        />
      )}

      {panel === "extra" && extraPanel?.content}
    </div>
  );
  const panelBox = (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-border bg-surface">
      {tabList}
      {panelBody}
    </div>
  );

  if (layout.mode === "tall") {
    return (
      <div ref={rootRef} className="@container h-full">
        <BroadcastDesk
          pitch={pitchArea}
          tools={switchView}
          controls={controls}
          coach={coach}
          analysis={panelBody}
          panel={panel}
          items={tabs.map(({ id, label }) => ({
            id,
            label,
            icon: PANEL_ICONS[id],
            select: () => setPanel(id),
          }))}
        />
      </div>
    );
  }

  const latest = feed[0];
  return (
    <div ref={rootRef} className="@container h-full">
      <div className="relative flex h-full gap-2" data-stage-layout={layout.mode}>
        <div className="flex min-h-0 shrink-0 flex-col gap-2" style={{ width: layout.pitchWidth }}>
          {pitchArea}
          {controls}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {switchView}
          {!drawer && panelBox}
          {drawer && (
            <>
              {/* Dar sütun: son olay (dokununca anlatım açılır) ve panel düğmeleri. */}
              <button
                type="button"
                onClick={() => openPanel("feed")}
                aria-label="Anlatımı aç"
                className="flex min-h-11 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface px-2 py-1.5 text-left text-xs leading-snug"
              >
                {latest ? (
                  <>
                    <span className="text-muted tabular-nums">{formatMatchMinute(latest.e)}</span>
                    <span className={cn(latest.e.type === "goal" && "font-semibold text-success")}>
                      {latest.text}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">Maç başlamadı.</span>
                )}
              </button>
              <div role="group" aria-label="Maç panelleri" className="grid grid-cols-2 gap-1">
                {tabs.map((tab) => {
                  const Icon = PANEL_ICONS[tab.id];
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => openPanel(tab.id)}
                      className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border border-border bg-surface px-0.5 text-[11px] leading-none font-medium"
                    >
                      <Icon className="size-4 text-muted" aria-hidden />
                      <span className="max-w-full truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
        {drawer && drawerOpen && (
          <>
            <button
              type="button"
              aria-label="Paneli kapat"
              className="absolute inset-0 z-20 cursor-default"
              onClick={() => setDrawerOpen(false)}
            />
            <div
              role="dialog"
              aria-label="Maç panelleri"
              className="drawer-right absolute inset-y-0 right-0 z-30 flex w-[min(22rem,78%)] flex-col rounded-lg border border-border bg-surface shadow-2xl"
            >
              <div className="flex items-stretch">
                {tabList}
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Kapat"
                  className="flex size-11 shrink-0 items-center justify-center border-b border-border text-muted"
                >
                  <X className="size-5" />
                </button>
              </div>
              {panelBody}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Ev sahibinin maskotu, sahanın sol alt köşesinde (ev sahibi tribünü tarafı). */
function StandMascot({ faded }: { faded: boolean }) {
  const stand = useContext(StandMascotContext);
  if (!stand) return null;
  return (
    <div
      className={`pointer-events-none absolute bottom-1 left-1 size-9 drop-shadow transition-opacity duration-300 match-wide:size-12 ${faded ? "opacity-20" : "opacity-90"}`}
    >
      <MascotView mascot={stand.mascot} club={stand.club} className="size-full" />
    </div>
  );
}
