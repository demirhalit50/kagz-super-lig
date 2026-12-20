import { soundEngine } from "@/lib/audio/engine";
import { volumeToGain } from "@/lib/audio/prefs";

/** Aynı anda birkaç kişi girer ya da çıkarsa tek ses çalar (sn). */
const CHIME_GAP = 0.4;
/** Giriş sesinin tepe seviyesi; ses ayarındaki seviyeyle çarpılır. */
const CHIME_LEVEL = 0.16;
/** İki notanın arası ve her notanın sönme süresi (sn). */
const NOTE_GAP = 0.11;
const NOTE_DECAY = 0.35;
/** Notalar (Hz). */
const MI = 659.25;
const SI = 987.77;

function browserContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/**
 * Ses odasının giriş ve çıkış sesleri (GAME_DESIGN › Ses odaları): biri girince (kendin girdiğinde
 * de) yükselen, biri çıkınca (kendin çıktığında da) inen kısa iki nota. Oyunun ses motorundan
 * ayrı, kendi ses bağlamını kullanır: sesli sohbetin kendisi gibi oyunun sesi kapalıyken ve sekme
 * arkadayken de çalar. Seviyesi ses ayarındaki seviyedir. Ses dosyası yoktur, tarayıcıda üretilir.
 */
export class VoiceChime {
  private ctx: AudioContext | null = null;
  private last = -Infinity;

  constructor(
    private readonly createContext: () => AudioContext | null = browserContext,
    private readonly volume: () => number = () => soundEngine().getPrefs().volume,
  ) {}

  /** "Katıl" dokunuşunun içinde çağrılır: tarayıcı ses bağlamını ancak bir dokunuşta açar. */
  prime(): void {
    try {
      this.ctx ??= this.createContext();
    } catch {
      this.ctx = null;
    }
    if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  /** Giriş sesi: Mi → Si, yükselen yumuşak bir "ding-dong". */
  join(): void {
    this.play(MI, SI);
  }

  /** Çıkış sesi: Si → Mi, girişin tersi. */
  leave(): void {
    this.play(SI, MI);
  }

  /** Bağlam açılmadıysa (dokunuş olmadı) ya da ses seviyesi sıfırsa çalmaz. */
  private play(first: number, second: number): void {
    const ctx = this.ctx;
    const level = CHIME_LEVEL * volumeToGain(this.volume());
    if (!ctx || ctx.state !== "running" || level <= 0) return;
    const now = ctx.currentTime;
    if (now - this.last < CHIME_GAP) return;
    this.last = now;
    note(ctx, first, now, level);
    note(ctx, second, now + NOTE_GAP, level);
  }
}

function note(ctx: AudioContext, freq: number, at: number, level: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_DECAY);
  osc.connect(gain).connect(ctx.destination);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(at);
  osc.stop(at + NOTE_DECAY + 0.02);
}

/** Uygulamanın tek giriş / çıkış sesi çalıcısı. */
export const voiceChime = new VoiceChime();
