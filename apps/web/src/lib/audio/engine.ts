import type { Cue } from "./cues";
import {
  DEFAULT_SOUND_PREFS,
  loadSoundPrefs,
  saveSoundPrefs,
  SOUND_PREFS_KEY,
  volumeToGain,
  type SoundPrefs,
} from "./prefs";
import {
  WHISTLE_PATTERNS,
  createChantBus,
  createCrowdBed,
  followTension,
  makeNoiseBuffer,
  playOoh,
  playRoar,
  playUproar,
  playWhistle,
  type CrowdBed,
  type CrowdTone,
} from "./synth";

/** Menü müzikleri (public/audio/CREDITS.md); her açılışta karışık sırayla çalar. */
export const MUSIC_TRACKS = [
  "/audio/music/funked-up.mp3",
  "/audio/music/drive.mp3",
  "/audio/music/hella-bumps.mp3",
  "/audio/music/action-track.mp3",
] as const;
export const OPENING_URL = "/audio/music/match-opening.mp3";
export const APPLAUSE_URL = "/audio/sfx/applause.mp3";

/** Menü müziği arka planda kalsın (#494'te önceki seviyeden −12 dB). */
const MUSIC_LEVEL = 0.125;
/** Sesli sohbetteyken (odaya bağlıyken) menü müziği bu oranda kısılır (≈ −10 dB). */
const VOICE_MUSIC_DUCK = 0.3;
/** Sesli sohbetteyken maç sesleri (tribün, düdük, marş, gol müziği) bu oranda kısılır (≈ −6 dB). */
const VOICE_MATCH_DUCK = 0.5;
/** Maç oynarken tribün uğultusunun seviyesi. */
const CROWD_LEVEL = 0.46;
/** Golde uğultu bu kadar kabarır, birkaç saniyede iner. */
const CROWD_GOAL_LEVEL = 0.95;
/** Deplasman golünde ev sahibi tribünü susar: uğultu buraya iner ve bu kadar kalır (sn). */
const CROWD_SHOCK_LEVEL = 0.05;
const CROWD_SHOCK_SECONDS = 11;
/** Gol müziği ve marş / tribün marşı çalarken uğultu bu oranda kısılır. */
const SONG_CROWD_DUCK = 0.75;
const CHANT_CROWD_DUCK = 0.7;
/** Gerilim güncellemesi arasındaki en uzun adım (sn): uzun aradan sonra ses sıçramasın. */
const TENSION_MAX_STEP = 0.25;
const FADE_SECONDS = 0.8;
/** Kulüp marşı ve gol müziği maç seslerinin üstünde bu seviyede çalar. */
const SONG_LEVEL = 0.6;
/** Parça istendikten bu kadar sonra (sn) hâlâ yüklenmediyse çalmaz: an geçmiştir. */
const SONG_MAX_LATE = 3;
/** Bellekte tutulan çözülmüş parça sayısı: iki marş, iki gol müziği, alkış (marş ~10 MB). */
const SONG_CACHE = 5;
/** Maç sürerken tribünden gelen marş yumuşak başlar (sn). */
const CHANT_FADE_IN = 2.5;
/** Parça kesilirken (yeni parça, duraklatma, ekrandan çıkış) sönme süresi (sn). */
const SONG_FADE = 1.2;
/** Aynı sesin üst üste binmemesi için en kısa ara (sn). */
const CUE_GAP = 0.35;
/** Maç ekranı kapandıktan sonra müziğin dönmesi için beklenen süre (ms). */
export const SCENE_RELEASE_MS = 250;

export interface SoundEngineDeps {
  createContext: () => AudioContext | null;
  createMusicElement: () => HTMLAudioElement | null;
  storage: () => Storage | null;
  fetchBuffer: (ctx: AudioContext, url: string) => Promise<AudioBuffer>;
  document: Document | null;
}

function browserDeps(): SoundEngineDeps {
  return {
    createContext: () => {
      const Ctor =
        typeof window === "undefined"
          ? undefined
          : (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
      return Ctor ? new Ctor() : null;
    },
    createMusicElement: () => (typeof Audio === "undefined" ? null : new Audio()),
    storage: () => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    },
    fetchBuffer: async (ctx, url) => {
      const res = await fetch(url);
      return ctx.decodeAudioData(await res.arrayBuffer());
    },
    document: typeof document === "undefined" ? null : document,
  };
}

/** Listeyi karıştırır (Fisher–Yates). */
function shuffled<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Uygulamanın tek ses motoru (GAME_DESIGN › Ses ve müzik). Menülerde müzik çalar; maç ekranı
 * (2D ya da 3D) açıkken müzik susar, maç oynarken tribün uğultusu ve olay sesleri gelir.
 * Tarayıcılar sesi ancak bir dokunuştan sonra başlatır: ses açıkken sayfa yeniden yüklenirse
 * ilk dokunuşta başlar. Sekme arkaya geçince her şey susar.
 */
export class SoundEngine {
  private prefs: SoundPrefs;
  private readonly listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private matchBus: GainNode | null = null;
  private music: HTMLAudioElement | null = null;
  private playlist: string[] = [];
  private track = 0;
  private musicStopTimer: ReturnType<typeof setTimeout> | null = null;
  private noise: AudioBuffer | null = null;
  private crowd: CrowdBed | null = null;
  private applause: AudioBuffer | null = null;
  private applauseLoading = false;
  private matchScenes = 0;
  private crowdHolds = 0;
  private hidden = false;
  private readonly lastCue = new Map<Cue, number>();
  private unlockArmed = false;
  /** Kulüp parçaları: adres → çözülmüş ses (en son kullanılan sonda). */
  private readonly songs = new Map<string, Promise<AudioBuffer>>();
  private song: { src: AudioBufferSourceNode; gain: GainNode; chant: boolean } | null = null;
  /** Uğultunun yumuşatılmış gerilimi ve son güncellendiği an. */
  private tone: CrowdTone = { home: 0, away: 0, hush: 0 };
  private toneAt = 0;
  /** Her istekte artar: geç yüklenen eski parça yenisinin yerine çalmaz. */
  private songToken = 0;
  /** İstenen parça henüz iniyor: tribün marşı araya girip onu düşürmesin. */
  private songLoading = false;
  /** Marşın tribün yankısı (ilk marşta kurulur). */
  private chantBus: AudioNode | null = null;
  private musicHolds = 0;
  private voiceHolds = 0;
  private opening: { start: number; applauseAt: number; endAt: number } | null = null;
  private openingMix: { music: boolean; gain: GainNode; stop: () => void } | null = null;

  constructor(private readonly deps: SoundEngineDeps = browserDeps()) {
    this.prefs = loadSoundPrefs(deps.storage());
    const doc = deps.document;
    if (doc) {
      this.hidden = doc.visibilityState === "hidden";
      doc.addEventListener("visibilitychange", () => {
        this.hidden = doc.visibilityState === "hidden";
        this.sync();
      });
    }
    if (this.prefs.enabled) this.armUnlock();
  }

  private lastTap = -Infinity;

  /** Menü dokunuşu. Ana ses yolunu kullanır, ayrı dosya veya ses bağlamı açmaz. */
  tap(): void {
    const { ctx, master, prefs } = this;
    if (
      !prefs.enabled ||
      !prefs.ui ||
      !prefs.volume ||
      this.hidden ||
      this.matchScenes ||
      !ctx ||
      !master ||
      ctx.state !== "running" ||
      ctx.currentTime - this.lastTap < 0.09
    )
      return;
    const now = ctx.currentTime;
    this.lastTap = now;
    const tone = ctx.createOscillator();
    const level = ctx.createGain();
    tone.frequency.setValueAtTime(660, now);
    tone.frequency.exponentialRampToValueAtTime(410, now + 0.055);
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(0.055, now + 0.004);
    level.gain.exponentialRampToValueAtTime(0.0001, now + 0.067);
    tone.connect(level);
    level.connect(master);
    tone.onended = () => {
      tone.disconnect();
      level.disconnect();
    };
    tone.start(now);
    tone.stop(now + 0.07);
  }

  getPrefs = (): SoundPrefs => this.prefs;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Tercihi değiştirir. Bir dokunuşun içinden çağrılmalı (tarayıcı ancak o an ses açar). */
  update(patch: Partial<SoundPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    saveSoundPrefs(this.deps.storage(), this.prefs);
    for (const fn of this.listeners) fn();
    if (this.prefs.enabled) this.unlock();
    this.sync();
  }

  /** Maçtaki ses düğmesi: maç sesleri duyuluyor mu. */
  matchSoundOn = (): boolean => this.prefs.enabled && this.prefs.match && this.prefs.volume > 0;

  /**
   * Maç ekranındaki "Sesi aç". Bu cihazda ses ayarına hiç dokunulmadıysa yalnızca maç sesleri
   * açılır: maçı açan kullanıcı menülerde birden müzikle karşılaşmaz. Dokunuş içinden çağrılmalı.
   */
  setMatchSound(on: boolean): void {
    if (!on) return this.update({ match: false });
    let untouched = false;
    try {
      untouched = !this.deps.storage()?.getItem(SOUND_PREFS_KEY);
    } catch {
      // Depo kapalı: saklanan tercih geçerli.
    }
    this.update({
      enabled: true,
      match: true,
      ...(this.prefs.volume > 0 ? {} : { volume: DEFAULT_SOUND_PREFS.volume }),
      ...(untouched ? { music: false } : {}),
    });
  }

  /**
   * Maç ekranı açıldı: müzik susar. Dönen fonksiyon ekran kapanınca çağrılır; müzik kısa bir
   * gecikmeyle döner (3D maç özetinde bir tekrar kapanıp sıradaki açılırken araya girmesin).
   */
  enterMatch(): () => void {
    this.matchScenes++;
    this.sync();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setTimeout(() => {
        this.matchScenes--;
        this.sync();
      }, SCENE_RELEASE_MS);
    };
  }

  /** Maç oynuyor: tribün uğultusu açılır. Dönen fonksiyon durunca çağrılır. */
  holdCrowd(): () => void {
    this.crowdHolds++;
    this.sync();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.crowdHolds--;
      this.sync();
    };
  }

  /**
   * Tribünün gerilimi (GAME_DESIGN › Ses ve müzik; `crowdTension`): saniyede ~10 kez çağrılır,
   * uğultuya yumuşayarak yansır (yükseliş hızlı, iniş yavaş). Maç oynamıyorken etkisizdir.
   */
  setTension(target: { home: number; away: number; hush: boolean }): void {
    const { ctx, crowd, tone } = this;
    if (!ctx || !crowd || this.crowdHolds === 0 || !this.matchAudible()) return;
    const now = ctx.currentTime;
    const dt = Math.min(TENSION_MAX_STEP, now - this.toneAt);
    this.toneAt = now;
    const next: CrowdTone = {
      home: followTension(tone.home, target.home, dt),
      away: followTension(tone.away, target.away, dt),
      // Nefes bir anda tutulur, sonuç belli olunca bir anda bırakılır.
      hush: target.hush ? Math.min(1, tone.hush + dt / 0.15) : Math.max(0, tone.hush - dt / 0.25),
    };
    this.tone = next;
    crowd.tone(next, now);
  }

  /** Kulüp parçası çalarken uğultu kısılır, bitince döner. */
  private syncCrowdDuck(): void {
    if (!this.ctx || !this.crowd) return;
    const level = this.song ? (this.song.chant ? CHANT_CROWD_DUCK : SONG_CROWD_DUCK) : 1;
    ramp(this.crowd.duck, level, this.ctx.currentTime, FADE_SECONDS);
  }

  /**
   * Kulüp parçası dinlenirken (kulüp sayfası, marş seçimi) menü müziği susar. Dönen fonksiyon
   * dinleme bitince çağrılır.
   */
  holdMusic(): () => void {
    this.musicHolds++;
    this.sync();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.musicHolds--;
      this.sync();
    };
  }

  /**
   * Sesli sohbetteyken konuşmalar duyulsun diye oyunun sesleri kısılır (GAME_DESIGN › Ses
   * odaları): menü müziği `VOICE_MUSIC_DUCK`, maç sesleri `VOICE_MATCH_DUCK` kadar. Dönen fonksiyon
   * odadan çıkınca çağrılır; sesler yumuşakça eski seviyesine döner.
   */
  holdVoice(): () => void {
    this.voiceHolds++;
    this.sync();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.voiceHolds--;
      this.sync();
    };
  }

  /** Maçtaki kulüp parçalarını önceden indirir; maç sesleri duyulmuyorsa hiçbir şey yapmaz. */
  preloadClubSongs(urls: readonly string[]): void {
    if (!this.ctx || !this.matchAudible()) return;
    for (const url of urls) void this.songBuffer(url).catch(() => undefined);
  }

  /**
   * Kulüp marşını ya da gol müziğini çalar (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol
   * müziği). Çalan parça söner, yenisi başlar. Maç sesleri duyulmuyorsa hiçbir şey yapmaz.
   */
  playClubSong(url: string): void {
    this.startSong(url, false);
  }

  /**
   * Maç sürerken taraftarın söylediği marş (GAME_DESIGN › Kulüp marşı ve gol müziği): tribünden
   * geliyormuş gibi boğuk, yankılı ve daha kısık. Başka parça çalıyorsa araya girmez, `false`
   * döner. Gol müziği onu susturur.
   */
  playChant(url: string, level = 1): boolean {
    if (this.song || this.songLoading || !this.ctx || !this.matchAudible()) return false;
    this.startSong(url, true, level);
    return true;
  }

  private startSong(url: string, chant: boolean, level = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.matchAudible()) return;
    const token = ++this.songToken;
    const asked = ctx.currentTime;
    this.songLoading = true;
    this.songBuffer(url)
      .finally(() => {
        if (token === this.songToken) this.songLoading = false;
      })
      .then((buf) => {
        const bus = this.matchBus;
        if (token !== this.songToken || !bus || !this.matchAudible()) return;
        if (ctx.currentTime - asked > SONG_MAX_LATE) return;
        this.fadeOutSong();
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.value = chant ? 0 : SONG_LEVEL;
        if (chant) {
          ramp(gain.gain, level, ctx.currentTime, CHANT_FADE_IN);
          this.chantBus ??= createChantBus(ctx, bus);
          src.connect(gain).connect(this.chantBus);
        } else src.connect(gain).connect(bus);
        const current = { src, gain, chant };
        src.onended = () => {
          gain.disconnect();
          if (this.song !== current) return;
          this.song = null;
          this.syncCrowdDuck();
        };
        src.start(ctx.currentTime + 0.02);
        this.song = current;
        this.syncCrowdDuck();
      })
      .catch(() => undefined);
  }

  /** Çalan kulüp parçası söner (duraklatma, zaman çubuğuyla atlama). */
  stopClubSong(): void {
    this.songToken++;
    this.songLoading = false;
    this.fadeOutSong();
  }

  /** Maçtan ayrı bir saat. Atla, geri sar veya duraklat sonrasında eski bir indirme çalamaz. */
  startOpening(offset: number, applauseAt: number, endAt: number): () => void {
    const opening = { start: performance.now() / 1000 - offset, applauseAt, endAt };
    this.openingMix?.stop();
    this.openingMix = null;
    this.opening = opening;
    this.sync();
    return () => {
      if (this.opening !== opening) return;
      this.opening = null;
      this.syncOpening();
    };
  }

  private syncOpening(): void {
    const { ctx, matchBus, opening, openingMix } = this;
    if (!ctx || !matchBus) return;
    const active = opening && this.matchAudible();
    if (active && openingMix?.music === this.prefs.music) return;
    openingMix?.stop();
    this.openingMix = null;
    if (!opening || !active) return;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(matchBus);
    ramp(gain.gain, 1, ctx.currentTime, 0.32);
    const nodes: AudioBufferSourceNode[] = [];
    const stop = () => {
      ramp(gain.gain, 0, ctx.currentTime, 0.16);
      for (const src of nodes) src.stop(ctx.currentTime + 0.18);
      setTimeout(() => gain.disconnect(), 250);
    };
    this.openingMix = { music: this.prefs.music, gain, stop };
    const play = async (url: string, volume: number, start: number) => {
      const buffer = await this.songBuffer(url).catch(() => null);
      if (!buffer || this.openingMix?.gain !== gain) return;
      const elapsed = performance.now() / 1000 - opening.start - start;
      if (elapsed >= buffer.duration) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const level = ctx.createGain();
      level.gain.value = volume;
      if (url === OPENING_URL) {
        const start = ctx.currentTime - elapsed;
        const exit = start + opening.applauseAt;
        const end = start + opening.endAt;
        const now = ctx.currentTime;
        level.gain.setValueAtTime(elapsed > opening.applauseAt ? volume * 0.68 : volume, now);
        if (exit > now) level.gain.setValueAtTime(volume, exit);
        if (exit + 1.1 > now) level.gain.linearRampToValueAtTime(volume * 0.68, exit + 1.1);
        if (end - 1.2 > now) level.gain.setValueAtTime(volume * 0.68, end - 1.2);
        if (end > now) level.gain.linearRampToValueAtTime(0, end);
      }
      src.connect(level).connect(gain);
      src.start(ctx.currentTime + Math.max(0, -elapsed), Math.max(0, elapsed));
      nodes.push(src);
    };
    if (this.prefs.music) void play(OPENING_URL, 0.34, 0);
    void play(APPLAUSE_URL, 0.56, opening.applauseAt);
  }

  /** Maç sesi çalar (ses ya da maç sesleri kapalıysa hiçbir şey yapmaz). */
  cue(cue: Cue): void {
    const ctx = this.ctx;
    if (!ctx || !this.matchBus || !this.noise || !this.matchAudible()) return;
    const now = ctx.currentTime;
    const last = this.lastCue.get(cue);
    if (last !== undefined && now - last < CUE_GAP) return;
    this.lastCue.set(cue, now);
    const when = now + 0.02;
    const bus = this.matchBus;
    switch (cue) {
      case "goal":
        // Ev sahibi golü: patlama, ardından ikinci dalga ve uzun alkış.
        playRoar(ctx, this.noise, bus, when, 1.35);
        playRoar(ctx, this.noise, bus, when + 2.4, 0.8);
        this.playApplause(when + 0.35, 1);
        this.swellCrowd(when);
        break;
      case "goalAway":
        // Tribün donar: kısa bir "of", sonra sessizlik; uzaktan deplasman köşesi sevinir.
        this.fadeOutSong();
        playOoh(ctx, this.noise, bus, when, false, 0.7);
        this.hushCrowd(when);
        playRoar(ctx, this.noise, bus, when + 0.5, 0.16);
        break;
      case "sigh":
        playOoh(ctx, this.noise, bus, when, false, 0.45);
        break;
      case "clap":
        this.playApplause(when + 0.15, 0.22, 2);
        break;
      case "save":
      case "bigSave":
        playOoh(ctx, this.noise, bus, when, cue === "bigSave");
        this.playApplause(when + 0.5, cue === "bigSave" ? 0.5 : 0.35, 4);
        break;
      case "chance":
      case "bigChance":
        playOoh(ctx, this.noise, bus, when, cue === "bigChance");
        break;
      case "uproar":
        playUproar(ctx, this.noise, bus, when);
        break;
      case "whistleFullTime":
        playWhistle(ctx, this.noise, bus, when, WHISTLE_PATTERNS.whistleFullTime);
        this.playApplause(when + 1.6, 0.5);
        break;
      default:
        playWhistle(ctx, this.noise, bus, when, WHISTLE_PATTERNS[cue]);
    }
  }

  private matchAudible(): boolean {
    return this.prefs.enabled && this.prefs.match && this.matchScenes > 0 && !this.hidden;
  }

  /** Ses açıkken sayfa yüklendiyse ilk dokunuşta başlat. */
  private armUnlock(): void {
    const doc = this.deps.document;
    if (!doc || this.unlockArmed) return;
    this.unlockArmed = true;
    const events = ["pointerup", "touchend", "keydown", "click"] as const;
    const onGesture = () => {
      for (const e of events) doc.removeEventListener(e, onGesture, true);
      this.unlockArmed = false;
      if (!this.prefs.enabled) return;
      this.unlock();
      this.sync();
    };
    for (const e of events) doc.addEventListener(e, onGesture, true);
  }

  /** Ses grafiğini kurar ya da askıdaki bağlamı sürdürür. */
  private unlock(): void {
    if (!this.ctx) {
      const ctx = this.deps.createContext();
      if (!ctx) return;
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0;
      this.musicBus.connect(this.master);
      this.matchBus = ctx.createGain();
      this.matchBus.gain.value = 0;
      this.matchBus.connect(this.master);
      this.noise = makeNoiseBuffer(ctx);
      // iOS müzik öğesini ancak bir dokunuşta çalmaya izin verir: o an bir kez başlatılır
      // (müzik istenmiyorsa `sync` kazancı sıfırda tutar ve hemen durdurur).
      const el = this.ensureMusic();
      if (el?.paused) void el.play().catch(() => undefined);
    }
    if (this.ctx.state === "suspended" && !this.hidden) void this.ctx.resume();
  }

  /** İstenen durumu (müzik, uğultu, seviyeler) ses grafiğine uygular. */
  private sync(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.musicBus || !this.matchBus) {
      if (this.prefs.enabled) this.armUnlock();
      return;
    }
    const now = ctx.currentTime;
    const on = this.prefs.enabled && !this.hidden;
    ramp(this.master.gain, on ? volumeToGain(this.prefs.volume) : 0, now, 0.2);

    if (this.hidden) {
      if (ctx.state === "running") void ctx.suspend();
    } else if (on && ctx.state === "suspended") {
      void ctx.resume();
    }

    // Müzik: yalnızca menülerde (kulüp parçası dinlenirken susar). Sesli sohbette kısılır.
    const voice = this.voiceHolds > 0;
    const musicOn = on && this.prefs.music && this.matchScenes === 0 && this.musicHolds === 0;
    this.syncMusic(musicOn, now, voice ? MUSIC_LEVEL * VOICE_MUSIC_DUCK : MUSIC_LEVEL);

    // Maç: ekran açıkken maç yolu açık; uğultu yalnızca maç oynarken.
    const matchOn = this.matchAudible();
    const matchLevel = voice ? VOICE_MATCH_DUCK : 1;
    ramp(this.matchBus.gain, matchOn ? matchLevel : 0, now, FADE_SECONDS / 2);
    if (matchOn) {
      if (!this.crowd && this.noise) {
        this.crowd = createCrowdBed(ctx, this.noise, this.matchBus);
        this.tone = { home: 0, away: 0, hush: 0 };
      }
      if (!this.applause) this.loadApplause();
    }
    if (this.crowd) {
      const level = matchOn && this.crowdHolds > 0 ? CROWD_LEVEL : 0;
      ramp(this.crowd.level, level, now, FADE_SECONDS);
    }
    this.syncOpening();
    if (!matchOn) this.stopClubSong();
    // Maç ekranından çıkıldı: parçalar bellekte tutulmaz.
    if (this.matchScenes === 0) this.songs.clear();
    if (this.crowd && !matchOn) {
      // Maç ekranından çıkıldı: uğultu söndükten sonra kaynaklar bırakılır.
      const bed = this.crowd;
      this.crowd = null;
      setTimeout(() => bed.stop(), FADE_SECONDS * 1000 + 100);
    }
  }

  private syncMusic(on: boolean, now: number, level: number): void {
    const bus = this.musicBus!;
    if (on) {
      if (this.musicStopTimer) {
        clearTimeout(this.musicStopTimer);
        this.musicStopTimer = null;
      }
      const el = this.ensureMusic();
      if (!el) return;
      ramp(bus.gain, level, now, FADE_SECONDS);
      if (el.paused) void el.play().catch(() => undefined);
      return;
    }
    ramp(bus.gain, 0, now, FADE_SECONDS / 2);
    const el = this.music;
    if (el && !el.paused && !this.musicStopTimer) {
      this.musicStopTimer = setTimeout(
        () => {
          this.musicStopTimer = null;
          el.pause();
        },
        (FADE_SECONDS / 2) * 1000 + 100,
      );
    }
  }

  private ensureMusic(): HTMLAudioElement | null {
    if (this.music) return this.music;
    const ctx = this.ctx;
    const el = this.deps.createMusicElement();
    if (!ctx || !el) return null;
    this.playlist = shuffled(MUSIC_TRACKS);
    this.track = 0;
    el.preload = "auto";
    el.src = this.playlist[0]!;
    el.addEventListener("ended", () => {
      this.track = (this.track + 1) % this.playlist.length;
      el.src = this.playlist[this.track]!;
      void el.play().catch(() => undefined);
    });
    // Ses seviyesi Web Audio kazancıyla ayarlanır (iOS öğenin kendi seviyesini değiştirmez).
    ctx.createMediaElementSource(el).connect(this.musicBus!);
    this.music = el;
    return el;
  }

  private loadApplause(): void {
    const ctx = this.ctx;
    if (!ctx || this.applauseLoading) return;
    this.applauseLoading = true;
    this.songBuffer(APPLAUSE_URL)
      .then((buf) => {
        this.applause = buf;
      })
      .catch(() => {
        // Alkışsız da olur; bir sonraki maç ekranında yeniden denenir.
        this.applauseLoading = false;
      });
  }

  /** Alkış; `seconds` verilirse o kadar sonra söner. */
  private playApplause(when: number, level: number, seconds?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.applause || !this.matchBus) return;
    const src = ctx.createBufferSource();
    src.buffer = this.applause;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g).connect(this.matchBus);
    src.onended = () => g.disconnect();
    src.start(when);
    if (seconds === undefined) return;
    g.gain.setValueAtTime(level, when + seconds * 0.5);
    g.gain.linearRampToValueAtTime(0, when + seconds);
    src.stop(when + seconds);
  }

  /** Parçanın çözülmüş hali; bellekte son `SONG_CACHE` parça tutulur. */
  private songBuffer(url: string): Promise<AudioBuffer> {
    if (url === APPLAUSE_URL && this.applause) return Promise.resolve(this.applause);
    const hit = this.songs.get(url);
    if (hit) {
      this.songs.delete(url);
      this.songs.set(url, hit);
      return hit;
    }
    const p = this.deps.fetchBuffer(this.ctx!, url);
    this.songs.set(url, p);
    // İndirilemeyen parça unutulur; bir sonraki istekte yeniden denenir.
    p.catch(() => {
      if (this.songs.get(url) === p) this.songs.delete(url);
    });
    for (const old of this.songs.keys()) {
      if (this.songs.size <= SONG_CACHE) break;
      this.songs.delete(old);
    }
    return p;
  }

  private fadeOutSong(): void {
    const s = this.song;
    const ctx = this.ctx;
    if (!s || !ctx) return;
    this.song = null;
    this.syncCrowdDuck();
    const now = ctx.currentTime;
    ramp(s.gain.gain, 0, now, SONG_FADE);
    s.src.stop(now + SONG_FADE + 0.05);
  }

  /** Deplasman golü: uğultu birden kesilir, tribün yavaş yavaş kendine gelir. */
  private hushCrowd(when: number): void {
    const level = this.crowd?.level;
    if (!level || this.crowdHolds === 0) return;
    level.cancelScheduledValues(when);
    level.setValueAtTime(level.value, when);
    level.linearRampToValueAtTime(CROWD_SHOCK_LEVEL, when + 0.8);
    level.setValueAtTime(CROWD_SHOCK_LEVEL, when + CROWD_SHOCK_SECONDS);
    level.linearRampToValueAtTime(CROWD_LEVEL, when + CROWD_SHOCK_SECONDS + 8);
  }

  /** Golde uğultu kabarır, sonra yavaşça eski seviyesine iner. */
  private swellCrowd(when: number): void {
    const level = this.crowd?.level;
    if (!level || this.crowdHolds === 0) return;
    level.cancelScheduledValues(when);
    level.setValueAtTime(level.value, when);
    level.linearRampToValueAtTime(CROWD_GOAL_LEVEL, when + 0.5);
    level.setValueAtTime(CROWD_GOAL_LEVEL, when + 6);
    level.linearRampToValueAtTime(CROWD_LEVEL, when + 15);
  }
}

/** AudioParam'ı şu anki değerinden hedefe yumuşakça götürür. */
function ramp(param: AudioParam, target: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(target, now + seconds);
}

let instance: SoundEngine | null = null;

/** Uygulamanın tek ses motoru (ilk kullanımda kurulur). */
export function soundEngine(): SoundEngine {
  instance ??= new SoundEngine();
  return instance;
}

/** Testler için: motoru verilen bağımlılıklarla yeniden kurar. */
export function resetSoundEngine(deps?: SoundEngineDeps): SoundEngine {
  instance = deps ? new SoundEngine(deps) : null;
  return instance ?? soundEngine();
}
