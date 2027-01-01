import {
  ApiRequestError,
  type LiveSpeedAction,
  type LiveState,
  type MatchLineups,
  type ShotPowers,
} from "@kagz/shared";
import { useMutation } from "@tanstack/react-query";
import { Maximize, Minimize } from "lucide-react";
import { MatchOpening, type OpeningData } from "./MatchOpening";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useClub } from "@/hooks/queries";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  liveShootoutNow,
  requestSecondsLeft,
  speedControlView,
  type LiveStore,
} from "./live-store";
import type { CoachPanels } from "./BroadcastDesk";
import { MatchStage } from "./MatchStage";
import { lineupNames } from "./report";
import { ShootoutScene } from "./Shootout";
import { useStageFullscreen } from "./useStageFullscreen";
import { LiveAdvice } from "./LiveAdvice";
import { LiveInjuryAlert } from "./LiveInjuryAlert";
import { LiveRoundPanel } from "./LiveRoundPanel";
import { useLiveClock, useLiveMatch } from "./useLiveMatch";

interface Props {
  opening?: OpeningData | null;
  fixtureId: string;
  lineups: MatchLineups | null;
  /** Şut hızı şeridi için vuruş güçleri (`MatchDetail.shotPowers`). */
  shotPowers?: ShotPowers;
  homeName: string;
  awayName: string;
  /** Kadrolar panelinde oyuncu gücü ve marş / gol müziği için iki kulüp. */
  homeClubId?: string;
  awayClubId?: string;
  /** Geniş ekranda kontrol satırında duran işlem düğmeleri (taktik, iddia, mikrofon). */
  coach?: CoachPanels;
  actions?: ReactNode;
}

/**
 * Canlı maç: ortak saatle oynar (GAME_DESIGN > Maç izleme kuralları). Duraklatma, geri sarma ve
 * "Sonuca atla" yok; hız iki menajerin onayıyla 2x olur, biri istediği an 1x'e döndürür.
 */
export function LiveMatchViewer({
  fixtureId,
  opening,
  lineups,
  shotPowers,
  homeName,
  awayName,
  homeClubId,
  awayClubId,
  coach,
  actions,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fullscreen = useStageFullscreen(rootRef);
  const { store, reconnecting, applyState } = useLiveMatch(fixtureId);
  const time = useLiveClock(store);
  const state = store.state;
  const [introDone, setIntroDone] = useState(false);
  // Kadrolar panelinde güç: iki kulübün herkese açık kadrosundan.
  const home = useClub(homeClubId);
  const away = useClub(awayClubId);
  const abilities = useMemo(
    () =>
      new Map(
        [...(home.data?.players ?? []), ...(away.data?.players ?? [])].map((p) => [
          p.id,
          p.currentAbility,
        ]),
      ),
    [home.data, away.data],
  );

  // İzlenen maçta ekranda görünen gol sayısı ("Skorlar" paneli gol olunca hemen yenilenir).
  const goalTimes = useMemo(
    () => store.events.filter((e) => e.type === "goal").map((e) => e.t),
    [store.events],
  );
  const shownGoals = time ? goalTimes.filter((t) => t <= time.matchSeconds).length : 0;

  // Son düdükten sonra penaltı atışları (ortak saat her karede yenilenir).
  const shootout = liveShootoutNow(store, Date.now());
  const names = useMemo(() => lineupNames(lineups), [lineups]);

  const overlay = !state
    ? "Canlı yayına bağlanılıyor…"
    : state.phase === "waiting"
      ? "Maç birazdan başlıyor."
      : store.frames.length === 0
        ? "Maç yükleniyor…"
        : null;

  return (
    <div ref={rootRef} className="relative h-full">
      {state?.phase === "waiting" && opening && !introDone && (
        <MatchOpening extended data={opening} onFinish={() => setIntroDone(true)} />
      )}
      <MatchStage
        coach={coach}
        events={store.events}
        lineups={lineups}
        frames={store.frames}
        condition={store.condition}
        abilities={abilities}
        shotPowers={shotPowers}
        fixtureId={fixtureId}
        homeClubId={homeClubId}
        awayClubId={awayClubId}
        shapeSide={state?.role === "home" ? "away" : state?.role === "away" ? "home" : undefined}
        interval={0.5}
        t={time?.matchSeconds ?? 0}
        goalHold={time?.goalPause ?? false}
        playing={state?.phase === "live"}
        scene={
          shootout && (
            <ShootoutScene view={shootout} homeName={homeName} awayName={awayName} names={names} />
          )
        }
        homeName={homeName}
        awayName={awayName}
        overlay={overlay}
        extraPanel={{
          label: "Skorlar",
          content: <LiveRoundPanel fixtureId={fixtureId} goals={shownGoals} />,
        }}
        badge={
          state?.phase === "live" ? (
            <span className="rounded bg-danger px-1 text-[11px] font-bold text-background">
              CANLI
            </span>
          ) : null
        }
        controls={
          <div className="flex flex-wrap items-center gap-2">
            {state && (
              <LiveSpeedControl
                fixtureId={fixtureId}
                store={store}
                state={state}
                onState={applyState}
              />
            )}
            {actions && (
              // Telefonda sahne tam ekranken bu düğmeler sahnenin yanındaki sütunda durur.
              <div className="landscape-stage-wide ml-auto items-center gap-2">{actions}</div>
            )}
            <Button
              variant="outline"
              size="icon"
              className={actions ? undefined : "ml-auto"}
              aria-label={fullscreen.full ? "Tam ekrandan çık" : "Tam ekran"}
              onClick={() => void fullscreen.toggle()}
            >
              {fullscreen.full ? <Minimize /> : <Maximize />}
            </Button>
            {state && state.role !== "spectator" && state.phase === "live" && !shootout && time && (
              <LiveInjuryAlert
                side={state.role}
                events={store.events}
                lineups={lineups}
                matchSeconds={time.matchSeconds}
              />
            )}
            {state && state.role !== "spectator" && state.phase === "live" && !shootout && time && (
              <LiveAdvice
                fixtureId={fixtureId}
                side={state.role}
                events={store.events}
                matchSeconds={time.matchSeconds}
                lineups={lineups}
                condition={store.condition}
              />
            )}
            {reconnecting && (
              <p role="status" className="w-full text-xs text-warning">
                Bağlantı koptu, yeniden bağlanılıyor…
              </p>
            )}
          </div>
        }
      />
    </div>
  );
}

function speedErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.status === 403) return "Hızı yalnızca maçın menajerleri seçer.";
    if (err.code === "speed_locked") return "Bugünkü maçların hızını admin belirledi.";
    if (err.status === 409) return "Hız bu arada değişti; ekran güncellendi.";
  }
  return "İstek gönderilemedi. Tekrar dene.";
}

function LiveSpeedControl({
  fixtureId,
  store,
  state,
  onState,
}: {
  fixtureId: string;
  store: LiveStore;
  state: LiveState;
  onState: (s: LiveState) => void;
}) {
  const mutation = useMutation({
    mutationFn: (action: LiveSpeedAction) =>
      api.liveSpeed({ params: { fixtureId }, body: { action } }),
    onSuccess: onState,
  });
  const view = speedControlView(state);
  const left = requestSecondsLeft(store, Date.now());
  const busy = mutation.isPending || state.phase !== "live" || state.shootout !== undefined;
  const act = (a: LiveSpeedAction) => mutation.mutate(a);
  const opponentSide = state.role === "home" ? "away" : "home";
  const opponentAway = state.role !== "spectator" && !state.connected[opponentSide];

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Hız">
      <span
        className={cn(
          "flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2 text-sm font-bold tabular-nums",
          state.speed > 1 ? "border-home bg-home/15 text-home" : "border-border",
        )}
        aria-label={`Hız ${state.speed}x`}
      >
        {state.speed}x
      </span>

      {view.kind === "locked" && (
        <span className="text-xs text-muted">Bugünkü maçlar {view.speed}x hızda yayınlanır.</span>
      )}
      {view.kind === "spectator" && (
        <span className="text-xs text-muted">Seyircisin; hızı menajerler seçer.</span>
      )}
      {view.kind === "ask" && (
        <Button variant="outline" disabled={busy} onClick={() => act("request")}>
          2x iste
        </Button>
      )}
      {view.kind === "waiting" && (
        <>
          <span role="status" className="text-xs text-muted">
            Rakibin onayı bekleniyor{left !== null ? ` (${left} sn)` : ""}
          </span>
          <Button variant="ghost" disabled={busy} onClick={() => act("reset")}>
            Vazgeç
          </Button>
        </>
      )}
      {view.kind === "answer" && (
        <>
          <span role="status" className="text-xs font-semibold">
            Rakip 2x istiyor{left !== null ? ` (${left} sn)` : ""}
          </span>
          <Button disabled={busy} onClick={() => act("accept")}>
            Kabul
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => act("decline")}>
            Reddet
          </Button>
        </>
      )}
      {view.kind === "fast" && (
        <Button variant="outline" disabled={busy} onClick={() => act("reset")}>
          1x'e dön
        </Button>
      )}

      {opponentAway && <span className="text-xs text-muted">Rakip şu an ekranda değil.</span>}
      {mutation.error && (
        <span role="alert" className="w-full text-xs text-danger">
          {speedErrorMessage(mutation.error)}
        </span>
      )}
    </div>
  );
}
