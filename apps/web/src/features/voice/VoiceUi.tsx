import {
  ApiRequestError,
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  type Club,
  type VoiceRoom,
} from "@kagz/shared";
import {
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorPlay,
  PhoneOff,
  ScreenShare,
  ScreenShareOff,
  UserX,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { enterLandscape, isTouchPhone } from "@/features/match/landscape";
import {
  useClubs,
  useKickVoiceParticipant,
  useStopVoiceShare,
  useVoiceRooms,
} from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { VoiceParticipant } from "./session";
import { useVoice } from "./VoiceProvider";

/** "Lig odası" ya da "Maç odası: EVS – DEP". */
export function voiceRoomTitle(room: VoiceRoom, clubs: ReadonlyMap<string, Club>): string {
  if (room.kind === "league") return "Lig odası";
  const home = clubs.get(room.homeClubId ?? "")?.shortName ?? "?";
  const away = clubs.get(room.awayClubId ?? "")?.shortName ?? "?";
  return `Maç odası: ${home} – ${away}`;
}

export function useClubMap(): ReadonlyMap<string, Club> {
  const clubs = useClubs();
  return new Map((clubs.data ?? []).map((c) => [c.id, c]));
}

/**
 * Odadayken alt menünün üstünde duran şerit: oda adı, paylaşılan ekranı izle, ekranını paylaş
 * (yalnızca bilgisayarda), mikrofon, ayrıl.
 */
export function VoiceBar() {
  const v = useVoice();
  const clubs = useClubMap();
  if (v.status === "idle" || !v.room) return null;
  const speaking = v.participants.filter((p) => p.speaking && !v.mutedIds.has(p.identity));
  const remoteSharer = v.sharers.find((p) => !p.isSelf);
  return (
    <>
      <div
        role="region"
        aria-label="Ses odası"
        className="vv-pin fixed inset-x-2 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-1 rounded-xl border border-border bg-surface p-1 pl-3 shadow-lg md:inset-x-auto md:right-4 md:bottom-4 md:w-96"
      >
        <Link to="/voice" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
          <span className="truncate text-sm font-semibold">{voiceRoomTitle(v.room, clubs)}</span>
          <span className="truncate text-xs text-muted">
            {v.status === "connecting"
              ? "Bağlanıyor…"
              : speaking.length
                ? `Konuşuyor: ${speaking.map((p) => p.name).join(", ")}`
                : remoteSharer
                  ? `${remoteSharer.name} ekranını paylaşıyor`
                  : `${v.participants.length} kişi${v.canSpeak ? "" : " · dinleyicisin"}`}
          </span>
        </Link>
        {remoteSharer && (
          <Button
            variant="secondary"
            size="icon"
            aria-label={`${remoteSharer.name} ekranını izle`}
            onClick={() => v.watch(remoteSharer.identity)}
          >
            <MonitorPlay />
          </Button>
        )}
        <ShareButton />
        <MicButton />
        <Button variant="ghost" size="icon" aria-label="Odadan ayrıl" onClick={v.leave}>
          <PhoneOff className="text-danger" />
        </Button>
      </div>
      {v.watching && <ScreenViewer sharer={v.watching} />}
    </>
  );
}

/**
 * Ekranını paylaş / paylaşımı durdur. Yalnızca paylaşabilen bilgisayarda görünür (telefon
 * tarayıcıları paylaşamaz); odada başkası paylaşırken kapalıdır (aynı anda tek paylaşım).
 */
function ShareButton() {
  const v = useVoice();
  if (!v.shareSupported || !v.canSpeak) return null;
  const self = v.participants.find((p) => p.isSelf);
  const sharing = self?.sharing ?? false;
  const other = v.sharers.some((p) => !p.isSelf);
  return (
    <Button
      variant={sharing ? "default" : "ghost"}
      size="icon"
      aria-pressed={sharing}
      disabled={v.status !== "connected" || (!sharing && (other || !v.canShare))}
      aria-label={
        sharing
          ? "Ekran paylaşımını durdur"
          : !v.canShare
            ? "Admin paylaşımını durdurdu"
            : other
              ? "Başkası ekranını paylaşıyor"
              : "Ekranını paylaş"
      }
      onClick={() => void v.toggleShare()}
    >
      {sharing ? <ScreenShareOff /> : <ScreenShare />}
    </Button>
  );
}

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * Paylaşılan ekran: bütün ekranı kaplar, paylaşım bitince kapanır. "Tam ekran" telefonda yataya
 * döner (Android); iPhone'da videonun kendi tam ekranı açılır.
 */
function ScreenViewer({ sharer }: { sharer: VoiceParticipant }) {
  const { attachScreen, watch } = useVoice();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!video.current) return;
    return attachScreen(sharer.identity, video.current);
  }, [attachScreen, sharer.identity]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) watch(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [watch]);

  const fullscreen = async () => {
    const el = box.current;
    const vid = video.current as FullscreenVideo | null;
    if (!el) return;
    if (!el.requestFullscreen) {
      vid?.webkitEnterFullscreen?.();
      return;
    }
    if (isTouchPhone()) await enterLandscape(el);
    else await el.requestFullscreen().catch(() => undefined);
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={`${sharer.name} ekranı`}
      className="fixed inset-0 z-50 flex flex-col bg-background"
    >
      <div className="flex items-center gap-1 border-b border-border bg-surface p-1 pt-[calc(0.25rem+env(safe-area-inset-top))] pl-4">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {sharer.name} ekranını paylaşıyor
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Tam ekran"
          onClick={() => void fullscreen()}
        >
          <Maximize2 />
        </Button>
        <Button variant="ghost" size="icon" aria-label="İzlemeyi kapat" onClick={() => watch(null)}>
          <X />
        </Button>
      </div>
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        className="min-h-0 w-full flex-1 bg-background object-contain"
      />
    </div>
  );
}

/**
 * Tam ekran maç sahnesinde (telefon) ses düğmesi: odadaysan mikrofon, değilsen ve maç odası
 * açıksa "maç odasına katıl".
 */
export function VoiceStageMic({ fixtureId }: { fixtureId: string }) {
  const v = useVoice();
  const rooms = useVoiceRooms();
  if (v.status === "connected") return <MicButton className="border border-border" />;
  const room = rooms.data?.find((r) => r.fixtureId === fixtureId);
  if (!room?.open) return null;
  return (
    <Button
      variant="secondary"
      size="icon"
      className="border border-border"
      aria-label="Maç odasına katıl"
      disabled={v.status === "connecting"}
      onClick={() => void v.join(room)}
    >
      <Headphones />
    </Button>
  );
}

function MicButton({ className }: { className?: string }) {
  const v = useVoice();
  const disabled = v.status !== "connected" || !v.canSpeak;
  return (
    <Button
      variant={v.micOn ? "default" : "secondary"}
      size="icon"
      disabled={disabled}
      className={className}
      aria-pressed={v.micOn}
      aria-label={
        !v.canSpeak ? "Dinleyicisin, mikrofon kapalı" : v.micOn ? "Mikrofonu kapat" : "Mikrofonu aç"
      }
      onClick={() => void v.toggleMic()}
    >
      {v.micOn ? <Mic /> : <MicOff />}
    </Button>
  );
}

/** Başlıktaki kulaklık düğmesi; odadayken yeşil nokta gösterir. */
export function VoiceHeaderLink() {
  const v = useVoice();
  return (
    <Link
      to="/voice"
      aria-label={v.status === "idle" ? "Sesli odalar" : "Sesli odalar (odadasın)"}
      className="relative flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
    >
      <Headphones className="size-5" />
      {v.status !== "idle" && (
        <span className="absolute top-2 right-2 size-2 rounded-full bg-success" aria-hidden />
      )}
    </Link>
  );
}

/** Odadaki kişiler: konuşma göstergesi, kendin için sessize al, admin için çıkar. */
export function ParticipantList({ isAdmin }: { isAdmin: boolean }) {
  const v = useVoice();
  const [kickTarget, setKickTarget] = useState<VoiceParticipant | null>(null);
  const [stopTarget, setStopTarget] = useState<VoiceParticipant | null>(null);
  return (
    <>
      <ul className="flex flex-col gap-1" aria-label="Odadaki kişiler">
        {v.participants.map((p) => {
          const muted = v.mutedIds.has(p.identity);
          return (
            <li
              key={p.identity}
              className="flex min-h-14 items-center gap-3 rounded-lg border border-border bg-surface px-3"
            >
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold",
                  p.speaking && !muted && "ring-2 ring-success",
                )}
                aria-hidden
              >
                {p.name.slice(0, 1).toLocaleUpperCase("tr")}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">
                  {p.name}
                  {p.isSelf && <span className="text-muted"> (sen)</span>}
                </span>
                <span className="text-xs text-muted">
                  {!p.canSpeak
                    ? "Dinleyici"
                    : p.speaking && !muted
                      ? "Konuşuyor"
                      : p.micOn
                        ? "Mikrofon açık"
                        : "Mikrofon kapalı"}
                  {muted && " · senin için sessiz"}
                  {p.sharing && " · ekranını paylaşıyor"}
                </span>
              </span>
              {!p.isSelf && p.sharing && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${p.name} ekranını izle`}
                  onClick={() => v.watch(p.identity)}
                >
                  <MonitorPlay />
                </Button>
              )}
              {!p.isSelf && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-pressed={muted}
                  aria-label={muted ? `${p.name} sesini aç` : `${p.name} benim için sessize al`}
                  onClick={() => v.toggleMute(p.identity)}
                >
                  {muted ? <VolumeX className="text-danger" /> : <Volume2 />}
                </Button>
              )}
              {!p.isSelf && isAdmin && p.sharing && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${p.name} ekran paylaşımını durdur`}
                  onClick={() => setStopTarget(p)}
                >
                  <MonitorOff />
                </Button>
              )}
              {!p.isSelf && isAdmin && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${p.name} odadan çıkar`}
                  onClick={() => setKickTarget(p)}
                >
                  <UserX />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {kickTarget && v.room && (
        <KickSheet
          roomId={v.room.id}
          target={kickTarget}
          onClose={() => setKickTarget(null)}
          onKicked={() => {
            v.dropParticipant(kickTarget.identity);
            setKickTarget(null);
          }}
        />
      )}
      {stopTarget && v.room && (
        <StopShareSheet
          roomId={v.room.id}
          target={stopTarget}
          onClose={() => setStopTarget(null)}
          onStopped={() => {
            v.stopShare(stopTarget.identity);
            setStopTarget(null);
          }}
        />
      )}
    </>
  );
}

function kickErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError && err.code === "not_found")
    return "Bu kişi artık odada değil.";
  if (err instanceof ApiRequestError && err.status === 400) {
    return `Gerekçe ${ADMIN_REASON_MIN}–${ADMIN_REASON_MAX} karakter olmalı.`;
  }
  return "Çıkarılamadı. Tekrar dene.";
}

function KickSheet({
  roomId,
  target,
  onClose,
  onKicked,
}: {
  roomId: string;
  target: VoiceParticipant;
  onClose: () => void;
  onKicked: () => void;
}) {
  const kick = useKickVoiceParticipant();
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  return (
    <ActionSheet
      title={`${target.name} odadan çıkarılsın mı?`}
      submitLabel="Çıkar"
      submitting={kick.isPending}
      canSubmit={trimmed.length >= ADMIN_REASON_MIN && trimmed.length <= ADMIN_REASON_MAX}
      error={kickErrorMessage(kick.error)}
      onClose={onClose}
      onSubmit={() =>
        kick.mutate({ roomId, userId: target.identity, reason: trimmed }, { onSuccess: onKicked })
      }
    >
      <p className="text-sm text-muted">Bir süre bu odaya tekrar giremez.</p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe
        <textarea
          className={fieldClass}
          rows={3}
          maxLength={ADMIN_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </ActionSheet>
  );
}

function stopShareErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError && err.code === "not_found")
    return "Bu kişi artık odada değil.";
  if (err instanceof ApiRequestError && err.status === 400) {
    return `Gerekçe ${ADMIN_REASON_MIN}–${ADMIN_REASON_MAX} karakter olmalı.`;
  }
  return "Durdurulamadı. Tekrar dene.";
}

function StopShareSheet({
  roomId,
  target,
  onClose,
  onStopped,
}: {
  roomId: string;
  target: VoiceParticipant;
  onClose: () => void;
  onStopped: () => void;
}) {
  const stop = useStopVoiceShare();
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  return (
    <ActionSheet
      title={`${target.name} ekran paylaşımı durdurulsun mu?`}
      submitLabel="Durdur"
      submitting={stop.isPending}
      canSubmit={trimmed.length >= ADMIN_REASON_MIN && trimmed.length <= ADMIN_REASON_MAX}
      error={stopShareErrorMessage(stop.error)}
      onClose={onClose}
      onSubmit={() =>
        stop.mutate({ roomId, userId: target.identity, reason: trimmed }, { onSuccess: onStopped })
      }
    >
      <p className="text-sm text-muted">
        Odada kalır, konuşmaya devam eder; bu bağlantıda yeniden paylaşamaz.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe
        <textarea
          className={fieldClass}
          rows={3}
          maxLength={ADMIN_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </ActionSheet>
  );
}

/** Oda listesinde tek oda: durum ve katıl düğmesi. */
export function VoiceRoomCard({ room }: { room: VoiceRoom }) {
  const v = useVoice();
  const clubs = useClubMap();
  const here = v.room?.id === room.id && v.status !== "idle";
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className="truncate">{voiceRoomTitle(room, clubs)}</span>
          {room.open ? <Badge variant="success">Açık</Badge> : <Badge>Kapalı</Badge>}
        </span>
        <span className="text-xs text-muted">
          {room.kind === "league"
            ? `Her zaman açık · herkes konuşur · ${room.participantCount} kişi`
            : room.open
              ? `${room.participantCount} kişi · ${room.canSpeak ? "herkes konuşur" : "sen dinleyicisin"}`
              : `${formatKickoff(room.opensAt!)} açılır`}
        </span>
      </div>
      <Button
        size="sm"
        variant={here ? "secondary" : "default"}
        disabled={!room.open || here || v.status === "connecting"}
        onClick={() => void v.join(room)}
      >
        {here ? (v.status === "connecting" ? "Bağlanıyor…" : "Odadasın") : "Katıl"}
      </Button>
    </li>
  );
}

/** Maç sayfasında: maç odası açıksa katıl düğmesi, odadaysa bilgi. */
export function MatchVoiceButton({ fixtureId }: { fixtureId: string }) {
  const v = useVoice();
  const rooms = useVoiceRooms();
  const room = rooms.data?.find((r) => r.fixtureId === fixtureId);
  if (!room?.open) return null;
  const here = v.room?.id === room.id && v.status !== "idle";
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2 pl-3 text-sm">
      <Headphones className="size-5 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1">
        {here
          ? "Maç odasındasın."
          : room.canSpeak
            ? "Maç odası açık: maçı izleyenlerle konuşabilirsin."
            : "Maç odası açık: konuşmaları dinleyebilirsin."}
      </span>
      {!here && (
        <Button size="sm" disabled={v.status === "connecting"} onClick={() => void v.join(room)}>
          Katıl
        </Button>
      )}
    </div>
  );
}
