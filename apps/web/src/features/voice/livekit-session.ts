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

/**
 * LiveKit oturumu. Sunucu token'ı verir; dinleyicinin token'ında `canPublish: false` olduğu için
 * mikrofon açılamaz. Ses kaydı yoktur. Bu dosya yalnızca odaya girilince yüklenir.
 */
export async function connectLiveKit(token: VoiceToken, selfName: string): Promise<VoiceSession> {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  const listeners = new Set<() => void>();
  const endListeners = new Set<(r: VoiceEndReason) => void>();
  const audioEls = new Map<string, HTMLMediaElement[]>();
  const locallyMuted = new Set<string>();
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
  });

  const applyVolume = (identity: string) => {
    room.remoteParticipants.get(identity)?.setVolume(locallyMuted.has(identity) ? 0 : 1);
  };

  room
    .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, participant) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.hidden = true;
      document.body.appendChild(el);
      audioEls.set(participant.identity, [...(audioEls.get(participant.identity) ?? []), el]);
      applyVolume(participant.identity);
      emit();
    })
    .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      for (const el of track.detach()) el.remove();
      emit();
    })
    .on(RoomEvent.ParticipantConnected, emit)
    .on(RoomEvent.ParticipantDisconnected, emit)
    .on(RoomEvent.ActiveSpeakersChanged, emit)
    .on(RoomEvent.TrackMuted, emit)
    .on(RoomEvent.TrackUnmuted, emit)
    .on(RoomEvent.LocalTrackPublished, emit)
    .on(RoomEvent.LocalTrackUnpublished, emit)
    .on(RoomEvent.ParticipantPermissionsChanged, emit)
    .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      for (const els of audioEls.values()) for (const el of els) el.remove();
      audioEls.clear();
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
