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
  /** Ekranını paylaşıyor mu (GAME_DESIGN › Ses odaları › Ekran paylaşımı). */
  sharing: boolean;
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
  /** Bu bağlantıda ekran paylaşabilir mi (konuşabilen paylaşır; admin durdurursa bir daha olmaz). */
  canShareScreen(): boolean;
  /** Kendi ekranını paylaşır ya da durdurur (yalnızca görüntü, ses yok). */
  setScreenShare(on: boolean): Promise<void>;
  /** Admin paylaşımı durdurduktan sonra hemen gösterir (gerçekte sunucu da bildirir). */
  stopShare(identity: string): void;
  /**
   * Kişinin paylaştığı ekranı video öğesinde gösterir; görüntü sonradan gelirse o zaman bağlanır.
   * Bağı bırakan fonksiyon döner.
   */
  attachScreen(identity: string, el: HTMLVideoElement): () => void;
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
  participants: { identity: string; name: string; canSpeak: boolean; sharing?: boolean }[];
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
  private shareAllowed: boolean;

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
        sharing: false,
      },
      ...parsed.participants.map((p) => ({
        ...p,
        isSelf: false,
        micOn: p.canSpeak,
        speaking: false,
        sharing: p.sharing ?? false,
      })),
    ];
    this.shareAllowed = token.canSpeak;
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

  canShareScreen() {
    return this.shareAllowed;
  }

  async setScreenShare(on: boolean) {
    this.list = this.list.map((p) => (p.isSelf ? { ...p, sharing: on && this.shareAllowed } : p));
    this.emit();
  }

  stopShare(identity: string) {
    this.list = this.list.map((p) => (p.identity === identity ? { ...p, sharing: false } : p));
    this.emit();
  }

  /** Sahte görüntü: tarayıcı destekliyorsa kayan bir test deseni (testlerde ve jsdom'da yok). */
  attachScreen(identity: string, el: HTMLVideoElement) {
    const name = this.list.find((p) => p.identity === identity)?.name ?? "";
    const canvas = document.createElement("canvas");
    if (typeof canvas.captureStream !== "function") return () => undefined;
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    if (!ctx) return () => undefined;
    let frame = 0;
    const draw = () => {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#22c55e";
      ctx.fillRect((frame * 4) % canvas.width, 160, 80, 40);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "28px sans-serif";
      ctx.fillText(`${name} ekranı (sahte)`, 24, 60);
      frame++;
    };
    draw();
    const timer = setInterval(draw, 100);
    el.srcObject = canvas.captureStream(10);
    return () => {
      clearInterval(timer);
      el.srcObject = null;
    };
  }

  /** Testler için: odaya biri girer. */
  addParticipant(p: { identity: string; name: string; canSpeak: boolean }) {
    this.list = [
      ...this.list,
      { ...p, isSelf: false, micOn: false, speaking: false, sharing: false },
    ];
    this.emit();
  }

  /** Testler için: odadaki biri ekranını paylaşır ya da bırakır. */
  setSharing(identity: string, on: boolean) {
    this.list = this.list.map((p) => (p.identity === identity ? { ...p, sharing: on } : p));
    this.emit();
  }

  /** Testler için: admin senin paylaşımını durdurur (sunucu izni yalnızca mikrofona indirir). */
  revokeShare() {
    this.shareAllowed = false;
    this.list = this.list.map((p) => (p.isSelf ? { ...p, sharing: false } : p));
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
