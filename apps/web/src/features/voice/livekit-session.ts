import type { VoiceToken } from "@kagz/shared";
import {
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteTrack,
} from "livekit-client";
import type { VoiceEndReason, VoiceParticipant, VoiceSession } from "./session";

/** LiveKit protokolündeki ekran paylaşımı kaynağı (`TrackSource.SCREEN_SHARE`). */
const SCREEN_SHARE_SOURCE = 3;

/**
 * LiveKit oturumu. Sunucu token'ı verir; dinleyicinin token'ında `canPublish: false` olduğu için
 * mikrofon açılamaz. Konuşabilen mikrofonunu ve ekranını (yalnızca görüntü) yayınlar; admin
 * paylaşımı durdurunca sunucu izni yalnızca mikrofona indirir. Kayıt yoktur. Bu dosya yalnızca
 * odaya girilince yüklenir.
 */
export async function connectLiveKit(token: VoiceToken, selfName: string): Promise<VoiceSession> {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  const listeners = new Set<() => void>();
  const endListeners = new Set<(r: VoiceEndReason) => void>();
  const audioEls = new Map<string, HTMLMediaElement[]>();
  const locallyMuted = new Set<string>();
  /** Ekran görüntüsünün gösterileceği video öğeleri (kişi → öğe). */
  const screenEls = new Map<string, HTMLVideoElement>();
  let leaving = false;

  const emit = () => {
    for (const cb of listeners) cb();
  };

  const toParticipant = (p: Participant, isSelf: boolean): VoiceParticipant => ({
    identity: p.identity,
    name: isSelf ? selfName : p.name || p.identity,
    isSelf,
    canSpeak: p.permissions?.canPublish ?? (isSelf ? token.canSpeak : true),
    micOn: p.isMicrophoneEnabled,
    speaking: p.isSpeaking,
    sharing: p.isScreenShareEnabled,
  });

  const canShareScreen = () => {
    const perms = room.localParticipant.permissions;
    if (!perms) return token.canSpeak;
    return (
      perms.canPublish &&
      (perms.canPublishSources.length === 0 ||
        perms.canPublishSources.includes(SCREEN_SHARE_SOURCE))
    );
  };

  const screenTrack = (identity: string) =>
    room.remoteParticipants.get(identity)?.getTrackPublication(Track.Source.ScreenShare)
      ?.videoTrack;

  const applyVolume = (identity: string) => {
    room.remoteParticipants.get(identity)?.setVolume(locallyMuted.has(identity) ? 0 : 1);
  };

  room
    .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant) => {
      if (track.kind === Track.Kind.Video) {
        const el = screenEls.get(participant.identity);
        if (el && track.source === Track.Source.ScreenShare) track.attach(el);
        emit();
        return;
      }
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.hidden = true;
      document.body.appendChild(el);
      audioEls.set(participant.identity, [...(audioEls.get(participant.identity) ?? []), el]);
      applyVolume(participant.identity);
      emit();
    })
    .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      // Ses öğelerini biz eklemiştik, kaldırılır; ekran görüntüsünün video öğesi arayüzündür.
      const els = track.detach();
      if (track.kind === Track.Kind.Audio) for (const el of els) el.remove();
      emit();
    })
    .on(RoomEvent.TrackPublished, emit)
    .on(RoomEvent.TrackUnpublished, emit)
    .on(RoomEvent.ParticipantConnected, emit)
    .on(RoomEvent.ParticipantDisconnected, emit)
    .on(RoomEvent.ActiveSpeakersChanged, emit)
    .on(RoomEvent.TrackMuted, emit)
    .on(RoomEvent.TrackUnmuted, emit)
    .on(RoomEvent.LocalTrackPublished, emit)
    .on(RoomEvent.LocalTrackUnpublished, emit)
    .on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
      // Admin paylaşımı durdurdu: sunucu yayını kaldırmasa bile burada kapanır.
      if (
        participant === room.localParticipant &&
        room.localParticipant.isScreenShareEnabled &&
        !canShareScreen()
      ) {
        void room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      }
      emit();
    })
    .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      for (const els of audioEls.values()) for (const el of els) el.remove();
      audioEls.clear();
      screenEls.clear();
      const why: VoiceEndReason = leaving
        ? "left"
        : reason === DisconnectReason.PARTICIPANT_REMOVED
          ? "kicked"
          : reason === DisconnectReason.ROOM_DELETED
            ? "closed"
            : "error";
      for (const cb of endListeners) cb(why);
    });

  await room.connect(token.url, token.token, { autoSubscribe: true });
  // Tarayıcı sesi yalnızca kullanıcı etkileşiminden sonra çalar; "Katıl" tıklaması bunu sağlar.
  await room.startAudio().catch(() => undefined);

  return {
    participants: () => [
      toParticipant(room.localParticipant, true),
      ...[...room.remoteParticipants.values()].map((p) => toParticipant(p, false)),
    ],
    setMic: async (on) => {
      await room.localParticipant.setMicrophoneEnabled(on);
      emit();
    },
    setLocallyMuted: (identity, muted) => {
      if (muted) locallyMuted.add(identity);
      else locallyMuted.delete(identity);
      applyVolume(identity);
    },
    dropParticipant: emit,
    canShareScreen,
    setScreenShare: async (on) => {
      await room.localParticipant.setScreenShareEnabled(on, {
        audio: false,
        contentHint: "detail",
        selfBrowserSurface: "exclude",
        systemAudio: "exclude",
      });
      emit();
    },
    stopShare: emit,
    attachScreen: (identity, el) => {
      screenEls.set(identity, el);
      screenTrack(identity)?.attach(el);
      return () => {
        if (screenEls.get(identity) === el) screenEls.delete(identity);
        screenTrack(identity)?.detach(el);
      };
    },
    leave: () => {
      leaving = true;
      void room.disconnect();
    },
    subscribe: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    onEnd: (cb) => {
      endListeners.add(cb);
    },
  };
}
