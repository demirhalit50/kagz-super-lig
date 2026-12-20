import type { VoiceToken } from "@kagz/shared";

/** Odadaki bir kişi (istemcinin gördüğü hâli). */
export interface VoiceParticipant {
  identity: string;
  name: string;
  isSelf: boolean;
  /** Konuşma izni var mı (maç odasında yalnızca iki menajer). */
  canSpeak: boolean;
  micOn: boolean;
  speaking: boolean;
}

/** Oturumun bitme nedeni: admin çıkardı, oda kapandı, kendisi ayrıldı ya da bağlantı koptu. */
export type VoiceEndReason = "kicked" | "closed" | "left" | "error";

/**
 * Ses bağlantısı. Gerçekte LiveKit (`livekit-session.ts`); mock'ta `FakeVoiceSession`. Ekranlar
 * yalnızca bu arayüzü bilir.
 */
export interface VoiceSession {
  participants(): VoiceParticipant[];
  setMic(on: boolean): Promise<void>;
  /** Kişiyi yalnızca bu cihazda sessize alır (ses seviyesi 0); başkaları duymaya devam eder. */
  setLocallyMuted(identity: string, muted: boolean): void;
  /** Admin çıkardıktan sonra listeden hemen düşürür (gerçekte sunucu da bildirir). */
  dropParticipant(identity: string): void;
  leave(): void;
  /** Kişiler ya da konuşma durumu değişince çağrılır. Aboneliği bırakan fonksiyon döner. */
  subscribe(cb: () => void): () => void;
  onEnd(cb: (reason: VoiceEndReason) => void): void;
}

/** Token'ın adresine göre bağlanır: `mock://` sahte oturum, diğerleri LiveKit. */
export async function connectVoice(token: VoiceToken, selfName: string): Promise<VoiceSession> {
  if (token.url.startsWith("mock://")) return new FakeVoiceSession(token, selfName);
  const { connectLiveKit } = await import("./livekit-session");
  return connectLiveKit(token, selfName);
}

interface FakeToken {
  participants: { identity: string; name: string; canSpeak: boolean }[];
}

const SPEAK_INTERVAL_MS = 1_500;

/**
 * Mock oturumu: ses yok. Kişiler mock token'ından okunur; konuşabilen kişiler sırayla
 * "konuşuyor" görünür ki konuşma göstergesi denenebilsin.
 */
export class FakeVoiceSession implements VoiceSession {
  private list: VoiceParticipant[];
  private listeners = new Set<() => void>();
  private endListeners = new Set<(r: VoiceEndReason) => void>();
  private timer: ReturnType<typeof setInterval> | null;
  private turn = 0;

  constructor(token: VoiceToken, selfName: string) {
    const parsed = JSON.parse(token.token) as FakeToken;
    this.list = [
      {
        identity: token.identity,
        name: selfName,
        isSelf: true,
        canSpeak: token.canSpeak,
        micOn: false,
        speaking: false,
      },
      ...parsed.participants.map((p) => ({
        ...p,
        isSelf: false,
        micOn: p.canSpeak,
        speaking: false,
      })),
    ];
    this.timer = setInterval(() => this.rotateSpeaker(), SPEAK_INTERVAL_MS);
  }

  private emit() {
    for (const cb of this.listeners) cb();
  }

  private rotateSpeaker() {
    const speakers = this.list.filter((p) => !p.isSelf && p.micOn);
    this.turn++;
    const current = speakers.length ? speakers[this.turn % (speakers.length + 1)] : undefined;
    this.list = this.list.map((p) =>
      p.isSelf ? p : { ...p, speaking: p.identity === current?.identity },
    );
    this.emit();
  }

  participants() {
    return this.list;
  }

  async setMic(on: boolean) {
    this.list = this.list.map((p) => (p.isSelf ? { ...p, micOn: on && p.canSpeak } : p));
    this.emit();
  }

  setLocallyMuted() {
    // Sahte oturumda ses yok; sessize alma durumu sağlayıcıda tutulur.
  }

  dropParticipant(identity: string) {
    this.list = this.list.filter((p) => p.identity !== identity);
    this.emit();
  }

  /** Testler için: odaya biri girer. */
  addParticipant(p: { identity: string; name: string; canSpeak: boolean }) {
    this.list = [...this.list, { ...p, isSelf: false, micOn: false, speaking: false }];
    this.emit();
  }

  /** Testler için: sunucunun oturumu bitirmesini taklit eder. */
  end(reason: VoiceEndReason) {
    this.stop();
    for (const cb of this.endListeners) cb(reason);
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  leave() {
    this.stop();
  }

  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  onEnd(cb: (reason: VoiceEndReason) => void) {
    this.endListeners.add(cb);
  }
}
