import { ApiRequestError, type VoiceRoom } from "@kagz/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMe, useVoiceRooms } from "@/hooks/queries";
import { api } from "@/lib/api";
import { soundEngine } from "@/lib/audio/engine";
import { voiceChime } from "./chime";
import {
  connectVoice,
  type VoiceEndReason,
  type VoiceParticipant,
  type VoiceSession,
} from "./session";

export type VoiceStatus = "idle" | "connecting" | "connected";

export interface VoiceContextValue {
  status: VoiceStatus;
  room: VoiceRoom | null;
  canSpeak: boolean;
  micOn: boolean;
  participants: VoiceParticipant[];
  /** Bu cihazda sessize alınan kişiler. */
  mutedIds: ReadonlySet<string>;
  error: string | null;
  /** Bu cihaz ekran paylaşabilir mi (telefon tarayıcıları paylaşamaz, yalnızca izler). */
  shareSupported: boolean;
  /** Bu bağlantıda ekran paylaşma izni (konuşabilen; admin durdurursa kalkar). */
  canShare: boolean;
  /** Ekranını paylaşanlar (odada aynı anda tek paylaşım olur). */
  sharers: VoiceParticipant[];
  /** İzlenen paylaşımın sahibi; paylaşım bitince kapanır. */
  watching: VoiceParticipant | null;
  join(room: VoiceRoom): Promise<void>;
  leave(): void;
  toggleMic(): Promise<void>;
  toggleMute(identity: string): void;
  dropParticipant(identity: string): void;
  toggleShare(): Promise<void>;
  watch(identity: string | null): void;
  /** Admin paylaşımı durdurunca hemen gösterir. */
  stopShare(identity: string): void;
  attachScreen(identity: string, el: HTMLVideoElement): () => void;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

const JOIN_ERRORS: Record<string, string> = {
  room_closed: "Oda kapalı. Maç odası maçtan 15 dakika önce açılır.",
  voice_kicked: "Admin seni bu odadan çıkardı; bir süre giremezsin.",
  not_found: "Oda bulunamadı.",
};

const END_MESSAGES: Record<VoiceEndReason, string | null> = {
  kicked: "Admin seni odadan çıkardı.",
  closed: "Oda kapandı.",
  error: "Ses bağlantısı koptu. Tekrar katılabilirsin.",
  left: null,
};

/** Ekran paylaşımı yalnızca bilgisayar tarayıcılarında var (telefonda `getDisplayMedia` yok). */
export function screenShareSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
}

/** Paylaşım seçiminden vazgeçmek hata değildir. */
const cancelled = (e: unknown) =>
  e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError");

export function joinErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError && JOIN_ERRORS[err.code]) return JOIN_ERRORS[err.code]!;
  if (err instanceof DOMException && err.name === "NotAllowedError") {
    return "Mikrofon izni verilmedi. Tarayıcı ayarlarından izin verebilirsin.";
  }
  return "Odaya bağlanılamadı. Tekrar dene.";
}

/**
 * Ses bağlantısı uygulama iskeleti düzeyinde tutulur: sayfalar arasında gezerken oda açık kalır.
 * Odaya mikrofon kapalı girilir (Halit kararı, 2026-12-01).
 */
export function VoiceProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const qc = useQueryClient();
  const session = useRef<VoiceSession | null>(null);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [canSpeak, setCanSpeak] = useState(false);
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [mutedIds, setMutedIds] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  const [watchId, setWatchId] = useState<string | null>(null);

  const reset = useCallback(() => {
    session.current = null;
    setStatus("idle");
    setRoom(null);
    setParticipants([]);
    setMutedIds(new Set());
    setCanShare(false);
    setWatchId(null);
  }, []);

  const leave = useCallback(() => {
    if (session.current) voiceChime.leave();
    session.current?.leave();
    reset();
    void qc.invalidateQueries({ queryKey: ["voice-rooms"] });
  }, [qc, reset]);

  const join = useCallback(
    async (target: VoiceRoom) => {
      // "Katıl" dokunuşunun içinde: giriş sesi için ses bağlamı ancak şimdi açılabilir.
      voiceChime.prime();
      session.current?.leave();
      reset();
      setError(null);
      setStatus("connecting");
      setRoom(target);
      try {
        const token = await api.joinVoiceRoom({ params: { roomId: target.id } });
        const s = await connectVoice(token, me.data?.user?.displayName ?? "Ben");
        session.current = s;
        setCanSpeak(token.canSpeak);
        setParticipants(s.participants());
        setCanShare(s.canShareScreen());
        // Giriş sesi: sen girince ve sonra odaya her yeni gelen için (odada olanlar için değil);
        // çıkış sesi: odadan biri çıkınca ve sen çıkınca.
        const others = (list: VoiceParticipant[]) =>
          new Set(list.filter((p) => !p.isSelf).map((p) => p.identity));
        let present = others(s.participants());
        voiceChime.join();
        s.subscribe(() => {
          if (session.current !== s) return;
          const list = s.participants();
          const now = others(list);
          if ([...now].some((id) => !present.has(id))) voiceChime.join();
          else if ([...present].some((id) => !now.has(id))) voiceChime.leave();
          present = now;
          setParticipants(list);
          setCanShare(s.canShareScreen());
        });
        s.onEnd((reason) => {
          if (session.current !== s) return;
          voiceChime.leave();
          setError(END_MESSAGES[reason]);
          reset();
          void qc.invalidateQueries({ queryKey: ["voice-rooms"] });
        });
        setStatus("connected");
        void qc.invalidateQueries({ queryKey: ["voice-rooms"] });
      } catch (e) {
        reset();
        setError(joinErrorMessage(e));
      }
    },
    [me.data?.user?.displayName, qc, reset],
  );

  const toggleMic = useCallback(async () => {
    const s = session.current;
    const self = s?.participants().find((p) => p.isSelf);
    if (!s || !self?.canSpeak) return;
    try {
      await s.setMic(!self.micOn);
      setError(null);
    } catch (e) {
      setError(joinErrorMessage(e));
    }
  }, []);

  const toggleMute = useCallback((identity: string) => {
    setMutedIds((old) => {
      const next = new Set(old);
      const muted = !next.has(identity);
      if (muted) next.add(identity);
      else next.delete(identity);
      session.current?.setLocallyMuted(identity, muted);
      return next;
    });
  }, []);

  const dropParticipant = useCallback((identity: string) => {
    session.current?.dropParticipant(identity);
  }, []);

  const sharers = useMemo(() => participants.filter((p) => p.sharing), [participants]);
  const toggleShare = useCallback(async () => {
    const s = session.current;
    const self = s?.participants().find((p) => p.isSelf);
    if (!s || !self) return;
    // Odada aynı anda tek paylaşım: başkası paylaşırken başlatılmaz.
    const other = s.participants().some((p) => !p.isSelf && p.sharing);
    if (!self.sharing && (other || !s.canShareScreen())) return;
    try {
      await s.setScreenShare(!self.sharing);
      setError(null);
    } catch (e) {
      if (!cancelled(e)) setError("Ekran paylaşılamadı. Tekrar dene.");
    }
  }, []);
  const watch = useCallback((identity: string | null) => setWatchId(identity), []);
  const stopShare = useCallback((identity: string) => {
    session.current?.stopShare(identity);
  }, []);
  const attachScreen = useCallback(
    (identity: string, el: HTMLVideoElement) =>
      session.current?.attachScreen(identity, el) ?? (() => undefined),
    [],
  );
  // Paylaşım bitince izleme kendiliğinden kapanır.
  const watching = sharers.find((p) => p.identity === watchId && !p.isSelf) ?? null;

  // Maç odası kapanınca (maç bittikten `voice.matchRoomCloseMinutes` sonra) bağlantı kapanır:
  // kapanış anı gelince ya da oda listeden düşünce / kapalı görününce. Sunucu odayı LiveKit'te
  // silmese de içeride kalınmaz (GAME_DESIGN › Ses odaları).
  const watchMatch = status === "connected" && room?.kind === "match";
  const rooms = useVoiceRooms(watchMatch);
  const listed = watchMatch ? rooms.data?.find((r) => r.id === room.id) : undefined;
  const closesAt = watchMatch ? (listed?.closesAt ?? room.closesAt) : null;
  const gone = watchMatch && rooms.isSuccess && !listed?.open;
  const closeRoom = useCallback(() => {
    if (!session.current) return;
    voiceChime.leave();
    session.current.leave();
    reset();
    setError(END_MESSAGES.closed);
    void qc.invalidateQueries({ queryKey: ["voice-rooms"] });
  }, [qc, reset]);
  useEffect(() => {
    if (gone) closeRoom();
  }, [gone, closeRoom]);
  useEffect(() => {
    if (!closesAt) return;
    const t = setTimeout(closeRoom, Math.max(0, Date.parse(closesAt) - Date.now()));
    return () => clearTimeout(t);
  }, [closesAt, closeRoom]);

  // Odadayken konuşmalar duyulsun diye oyunun müziği ve maç sesleri kısılır (GAME_DESIGN › Ses
  // odaları); ayrılınca eski seviyesine döner.
  useEffect(() => (status === "connected" ? soundEngine().holdVoice() : undefined), [status]);

  // Çıkış yapınca ya da iskelet kapanınca bağlantı kapanır.
  useEffect(() => () => session.current?.leave(), []);

  const value = useMemo<VoiceContextValue>(
    () => ({
      status,
      room,
      canSpeak,
      micOn: participants.find((p) => p.isSelf)?.micOn ?? false,
      participants,
      mutedIds,
      error,
      shareSupported: screenShareSupported(),
      canShare,
      sharers,
      watching,
      join,
      leave,
      toggleMic,
      toggleMute,
      dropParticipant,
      toggleShare,
      watch,
      stopShare,
      attachScreen,
    }),
    [
      status,
      room,
      canSpeak,
      participants,
      mutedIds,
      error,
      canShare,
      sharers,
      watching,
      join,
      leave,
      toggleMic,
      toggleMute,
      dropParticipant,
      toggleShare,
      watch,
      stopShare,
      attachScreen,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceContextValue {
  const v = useContext(VoiceContext);
  if (!v) throw new Error("useVoice VoiceProvider içinde kullanılmalı");
  return v;
}
