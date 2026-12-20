import { soundEngine } from "@/lib/audio/engine";
import { volumeToGain } from "@/lib/audio/prefs";

/** Aynı anda birkaç kişi girerse tek ses çalar (sn). */
const CHIME_GAP = 0.4;
/** Giriş sesinin tepe seviyesi; ses ayarındaki seviyeyle çarpılır. */
const CHIME_LEVEL = 0.16;
/** İki notanın arası ve her notanın sönme süresi (sn). */
const NOTE_GAP = 0.11;
const NOTE_DECAY = 0.35;

function browserContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/**
 * Ses odasına biri girince (kendin girdiğinde de) çalan kısa, iki notalı ses (GAME_DESIGN › Ses
 * odaları). Oyunun ses motorundan ayrı, kendi ses bağlamını kullanır: sesli sohbetin kendisi gibi
 * oyunun sesi kapalıyken ve sekme arkadayken de çalar. Seviyesi ses ayarındaki seviyedir.
 * Ses dosyası yoktur, tarayıcıda üretilir.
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

  /** Giriş sesi. Bağlam açılmadıysa (dokunuş olmadı) ya da ses seviyesi sıfırsa çalmaz. */
  join(): void {
    const ctx = this.ctx;
    const level = CHIME_LEVEL * volumeToGain(this.volume());
    if (!ctx || ctx.state !== "running" || level <= 0) return;
    const now = ctx.currentTime;
    if (now - this.last < CHIME_GAP) return;
    this.last = now;
    // Mi → Si: yükselen, yumuşak bir "ding-dong".
    note(ctx, 659.25, now, level);
    note(ctx, 987.77, now + NOTE_GAP, level);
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

/** Uygulamanın tek giriş sesi çalıcısı. */
export const voiceChime = new VoiceChime();
