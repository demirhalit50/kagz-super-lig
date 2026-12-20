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
  join(room: VoiceRoom): Promise<void>;
  leave(): void;
  toggleMic(): Promise<void>;
  toggleMute(identity: string): void;
  dropParticipant(identity: string): void;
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

  const reset = useCallback(() => {
    session.current = null;
    setStatus("idle");
    setRoom(null);
    setParticipants([]);
    setMutedIds(new Set());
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
      join,
      leave,
      toggleMic,
      toggleMute,
      dropParticipant,
    }),
    [
      status,
      room,
      canSpeak,
      participants,
      mutedIds,
      error,
      join,
      leave,
      toggleMic,
      toggleMute,
      dropParticipant,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceContextValue {
  const v = useContext(VoiceContext);
  if (!v) throw new Error("useVoice VoiceProvider içinde kullanılmalı");
  return v;
}
