/**
 * Tribün ve hakem sesleri, dosya olmadan Web Audio ile üretilir (GAME_DESIGN › Ses ve müzik):
 * uzaktan duyulan büyük bir kalabalık, süzgeçten geçmiş gürültüye yakındır; "aaa" ve "ooo"
 * renkleri insan sesinin formant frekanslarıyla verilir. Düdük, titreşen bir sinüstür (bezelye
 * düdüğünün içindeki top tonu saniyede ~30 kez oynatır).
 */

/** Pembe gürültü (Paul Kellet süzgeci); iki kanal birbirinden bağımsız, döngüye uygun. */
export function makeNoiseBuffer(ctx: BaseAudioContext, seconds = 4): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    // Döngü noktasında tık olmasın: baş ve sondaki 20 ms yumuşakça birbirine geçer.
    const fade = Math.floor(ctx.sampleRate * 0.02);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      const end = length - fade + i;
      data[end] = data[end]! * (1 - k) + data[i]! * k;
    }
  }
  return buffer;
}

function noiseSource(ctx: BaseAudioContext, noise: AudioBuffer): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  return src;
}

function bandpass(ctx: BaseAudioContext, freq: number, q: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function gain(ctx: BaseAudioContext, value: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/** Yavaş dalgalanma: `param` etrafında `depth` genlikle `rate` Hz'lik sinüs. */
function lfo(ctx: BaseAudioContext, rate: number, depth: number, param: AudioParam) {
  const osc = ctx.createOscillator();
  osc.frequency.value = rate;
  const d = gain(ctx, depth);
  osc.connect(d).connect(param);
  return osc;
}

/** Uğultunun o anki rengi; hepsi 0–1. */
export interface CrowdTone {
  /** Ev sahibinin atağı: coşku. */
  home: number;
  /** Deplasmanın atağı: tedirgin uğultu ve ıslık. */
  away: number;
  /** Nefes tutma (şut havada). */
  hush: number;
}

export interface CrowdBed {
  /** Uğultunun seviyesi (0 = sessiz). */
  level: AudioParam;
  /** Kulüp parçası çalarken kısma (1 = kısılmıyor). */
  duck: AudioParam;
  /** Gerilimi ses rengine uygular (saniyede ~10 kez; yumuşatması çağırandadır). */
  tone(tone: CrowdTone, now: number): void;
  stop(): void;
}

/** Uğultu yükselirken / inerken geçen süre (sn): hedefin %95'ine varış. */
export const TENSION_RISE = 0.8;
export const TENSION_FALL = 2.5;

/** Bir adım yumuşatma: yükseliş hızlı, iniş yavaş (`dt` gerçek saniye). */
export function followTension(current: number, target: number, dt: number): number {
  const seconds = target > current ? TENSION_RISE : TENSION_FALL;
  return target + (current - target) * Math.exp((-3 * Math.max(0, dt)) / seconds);
}

/** Sakin uğultunun süzgeci ve tam gerilimde açıldığı yer (Hz): tehlikede ses parlar. */
const BED_LOWPASS = [2600, 5200] as const;

/**
 * Tribün uğultusu: alçak bir mırıltı, ortada konuşma bandı ve birkaç saniyede bir kabarıp inen
 * dalga. Sürekli çalar; seviyesi `level` ile açılıp kısılır. `tone` ile gerilim eklenir: uğultu
 * kabarır, perdesi ve parlaklığı açılır; ev atağında "eee" diye coşku, rakip atağında alçak,
 * titrek bir homurtu ve ıslıklar girer.
 */
export function createCrowdBed(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
): CrowdBed {
  const out = gain(ctx, 0);
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = BED_LOWPASS[0];
  const boost = gain(ctx, 1);
  const duck = gain(ctx, 1);
  lowpass.connect(boost).connect(out).connect(duck).connect(destination);

  const layers: { freq: number; q: number; level: number; swell: number; rate: number }[] = [
    { freq: 420, q: 0.7, level: 0.55, swell: 0.08, rate: 0.07 },
    { freq: 900, q: 1.4, level: 0.32, swell: 0.1, rate: 0.13 },
    { freq: 1500, q: 2.2, level: 0.14, swell: 0.06, rate: 0.29 },
  ];
  const sources: AudioScheduledSourceNode[] = [];
  const bands: { filter: BiquadFilterNode; freq: number }[] = [];
  const band = (freq: number, q: number) => {
    const filter = bandpass(ctx, freq, q);
    bands.push({ filter, freq });
    return filter;
  };
  for (const layer of layers) {
    const src = noiseSource(ctx, noise);
    const g = gain(ctx, layer.level);
    src.connect(band(layer.freq, layer.q)).connect(g).connect(lowpass);
    // Katmanlar gürültünün farklı yerinden başlar: aynı dalga üst üste binmesin.
    src.start(0, Math.random() * noise.duration);
    const wave = lfo(ctx, layer.rate, layer.swell, g.gain);
    wave.start();
    sources.push(src, wave);
  }

  // Gerilim katmanları tek gürültü kaynağını paylaşır; sakinken kazançları sıfırdır.
  const voices = noiseSource(ctx, noise);
  voices.start(0, Math.random() * noise.duration);
  const cheer = gain(ctx, 0);
  for (const [freq, q, level] of [
    [620, 3, 0.8],
    [1150, 4, 0.6],
    [2400, 4, 0.3],
  ] as const)
    voices.connect(band(freq, q)).connect(gain(ctx, level)).connect(cheer);
  cheer.connect(lowpass);

  const nerves = gain(ctx, 0);
  const grumble = gain(ctx, 1);
  voices.connect(band(310, 2.5)).connect(grumble);
  voices.connect(band(720, 4)).connect(gain(ctx, 0.5)).connect(grumble);
  const shiver = lfo(ctx, 4.3, 0.22, grumble.gain);
  shiver.start();
  grumble.connect(nerves).connect(lowpass);
  sources.push(voices, shiver);

  // Islıklar: dar bantlı gürültü, her biri kendi hızında kayar ve gelip gider.
  const whistles = gain(ctx, 0);
  for (const [freq, slide, swell] of [
    [2050, 0.31, 0.43],
    [2480, 0.23, 0.61],
    [2930, 0.37, 0.29],
  ] as const) {
    const filter = bandpass(ctx, freq, 45);
    const g = gain(ctx, 0.5);
    voices.connect(filter).connect(g).connect(whistles);
    const pitch = lfo(ctx, slide, 130, filter.frequency);
    const come = lfo(ctx, swell, 0.5, g.gain);
    pitch.start();
    come.start();
    sources.push(pitch, come);
  }
  // Uğultunun süzgecinden geçmez: kalabalığın üstünde duyulur.
  whistles.connect(boost);

  return {
    level: out.gain,
    duck: duck.gain,
    tone: ({ home, away, hush }, now) => {
      const heat = Math.max(home, away);
      const breath = 1 - 0.65 * hush;
      const set = (param: AudioParam, value: number) => {
        param.cancelScheduledValues(now);
        param.setTargetAtTime(value, now, 0.05);
      };
      set(boost.gain, (1 + 0.9 * home + 0.5 * away) * breath);
      set(cheer.gain, 1.5 * home ** 1.5 + 0.35 * away ** 1.5);
      set(nerves.gain, 1.3 * away);
      set(whistles.gain, 2.2 * away ** 2 * (1 - hush));
      set(lowpass.frequency, BED_LOWPASS[0] + (BED_LOWPASS[1] - BED_LOWPASS[0]) * heat);
      for (const b of bands) set(b.filter.frequency, b.freq * (1 + 0.16 * home + 0.07 * away));
    },
    stop: () => {
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // Zaten durmuş.
        }
      }
      out.disconnect();
    },
  };
}

interface Voice {
  /** Formant frekansları (Hz), başlangıç → bitiş. */
  formants: { from: number; to: number; q: number; level: number }[];
  /** Tepe seviyesi. */
  peak: number;
  attack: number;
  hold: number;
  release: number;
  /** Hızlı dalgalanma (yuhalama gibi), Hz; 0 = yok. */
  tremolo?: number;
}

/** Kalabalıktan tek bir tepki ("aaa", "ooo"); kendi kendini temizler. */
function playVoice(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
  when: number,
  voice: Voice,
) {
  const total = voice.attack + voice.hold + voice.release;
  const src = noiseSource(ctx, noise);
  const env = gain(ctx, 0);
  for (const f of voice.formants) {
    const bp = bandpass(ctx, f.from, f.q);
    bp.frequency.setValueAtTime(f.from, when);
    bp.frequency.linearRampToValueAtTime(f.to, when + voice.attack + voice.hold);
    src.connect(bp).connect(gain(ctx, f.level)).connect(env);
  }
  env.connect(destination);
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(voice.peak, when + voice.attack);
  env.gain.setValueAtTime(voice.peak, when + voice.attack + voice.hold);
  env.gain.exponentialRampToValueAtTime(0.0001, when + total);
  let trem: OscillatorNode | null = null;
  if (voice.tremolo) {
    trem = lfo(ctx, voice.tremolo, voice.peak * 0.25, env.gain);
    trem.start(when);
    trem.stop(when + total);
  }
  src.start(when, Math.random() * noise.duration);
  src.stop(when + total + 0.05);
  src.onended = () => env.disconnect();
}

/** Gol: "aaa" diye yükselen, birkaç saniye süren coşku (iki kat ses, biri gecikmeli). */
export function playRoar(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
  when: number,
  /** Seviye çarpanı (deplasman köşesinde kısık). */
  scale = 1,
) {
  const aah = (shift: number, peak: number, delay: number) =>
    playVoice(ctx, noise, destination, when + delay, {
      formants: [
        { from: 640 * shift, to: 760 * shift, q: 3, level: 1 },
        { from: 1080 * shift, to: 1220 * shift, q: 4, level: 0.7 },
        { from: 2500 * shift, to: 2700 * shift, q: 5, level: 0.25 },
        { from: 500, to: 600, q: 0.6, level: 0.35 },
      ],
      peak,
      attack: 0.4,
      hold: 2.6,
      release: 3.6,
    });
  aah(1, 0.9 * scale, 0);
  aah(1.12, 0.55 * scale, 0.18);
}

/** Kaçan fırsat: kısa, inen bir "ooo". */
export function playOoh(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
  when: number,
  big: boolean,
  /** Seviye çarpanı (küçük fırsatta kısık). */
  scale = 1,
) {
  playVoice(ctx, noise, destination, when, {
    formants: [
      { from: 380, to: 300, q: 4, level: 1 },
      { from: 880, to: 720, q: 5, level: 0.5 },
      { from: 450, to: 400, q: 0.8, level: 0.3 },
    ],
    peak: (big ? 0.75 : 0.45) * scale,
    attack: 0.22,
    hold: big ? 0.7 : 0.35,
    release: big ? 1.6 : 1.1,
  });
}

/** Kırmızı kart, kavga: alçak, dalgalı uğultu (yuhalamaya yakın). */
export function playUproar(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
  when: number,
) {
  playVoice(ctx, noise, destination, when, {
    formants: [
      { from: 300, to: 330, q: 3, level: 1 },
      { from: 700, to: 760, q: 4, level: 0.5 },
      { from: 420, to: 420, q: 0.7, level: 0.3 },
    ],
    peak: 0.55,
    attack: 0.5,
    hold: 1.4,
    release: 1.6,
    tremolo: 5,
  });
}

/** Düdük çalışları (sn): [çal, sus, çal, …]. */
export const WHISTLE_PATTERNS = {
  whistleShort: [0.22],
  whistleStart: [0.65],
  whistlePenalty: [0.95],
  whistleHalfTime: [0.3, 0.16, 0.85],
  whistleFullTime: [0.3, 0.16, 0.3, 0.16, 1.2],
} as const;

/** Hakem düdüğü: titreşen ~2,9 kHz ton, ikinci harmonik ve biraz nefes. */
export function playWhistle(
  ctx: BaseAudioContext,
  noise: AudioBuffer,
  destination: AudioNode,
  when: number,
  pattern: readonly number[],
) {
  const total = pattern.reduce((a, b) => a + b, 0);
  const env = gain(ctx, 0);
  env.connect(destination);
  const peak = 0.16;
  let t = when;
  pattern.forEach((d, i) => {
    if (i % 2 === 0) {
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.015);
      env.gain.setValueAtTime(peak, t + d - 0.05);
      env.gain.linearRampToValueAtTime(0, t + d);
    }
    t += d;
  });

  const pitch = 2850 + Math.random() * 200;
  const tone = ctx.createOscillator();
  tone.frequency.value = pitch;
  const harmonic = ctx.createOscillator();
  harmonic.frequency.value = pitch * 2;
  const trill = 28 + Math.random() * 8;
  const vibrato = lfo(ctx, trill, 90, tone.frequency);
  const vibrato2 = lfo(ctx, trill, 180, harmonic.frequency);
  const body = gain(ctx, 0.7);
  const tremolo = lfo(ctx, trill, 0.25, body.gain);
  tone.connect(body);
  harmonic.connect(gain(ctx, 0.08)).connect(body);
  body.connect(env);
  const breath = noiseSource(ctx, noise);
  breath
    .connect(bandpass(ctx, pitch, 6))
    .connect(gain(ctx, 0.35))
    .connect(env);

  const nodes = [tone, harmonic, vibrato, vibrato2, tremolo];
  for (const n of nodes) {
    n.start(when);
    n.stop(when + total + 0.05);
  }
  breath.start(when, Math.random() * noise.duration);
  breath.stop(when + total + 0.05);
  tone.onended = () => env.disconnect();
}

/** Tribün marşının yankı süresi (sn) ve doğrudan / yankılı seviyesi. */
const CHANT_ECHO_SECONDS = 1.9;
const CHANT_DRY = 0.3;
const CHANT_WET = 0.45;

/**
 * Tribünden gelen marşın yolu: bas ve tiz kesilir (uzaktaki hoparlör ve kalabalık), stadyum
 * yankısı eklenir. Dönen düğüme bağlanan parça `out`a böyle ulaşır.
 */
export function createChantBus(ctx: BaseAudioContext, out: AudioNode): AudioNode {
  const input = ctx.createBiquadFilter();
  input.type = "highpass";
  input.frequency.value = 170;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 2600;
  input.connect(soft);
  const dry = ctx.createGain();
  dry.gain.value = CHANT_DRY;
  soft.connect(dry).connect(out);

  const length = Math.floor(ctx.sampleRate * CHANT_ECHO_SECONDS);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  const echo = ctx.createConvolver();
  echo.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = CHANT_WET;
  soft.connect(echo).connect(wet).connect(out);
  return input;
}
