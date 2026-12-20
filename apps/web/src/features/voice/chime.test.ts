import { describe, expect, it, vi } from "vitest";
import { VoiceChime } from "./chime";

/** Giriş sesinin kurduğu düğümleri sayan sahte ses bağlamı. */
function fakeContext(state: AudioContextState = "running") {
  const param = () => ({
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    oscillators: [] as { frequency: ReturnType<typeof param>; start: ReturnType<typeof vi.fn> }[],
    peaks: [] as number[],
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    createOscillator: () => {
      const o = {
        type: "",
        frequency: param(),
        connect: (next: unknown) => next,
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      ctx.oscillators.push(o);
      return o;
    },
    createGain: () => {
      const gain = param();
      gain.linearRampToValueAtTime.mockImplementation((v: number) => ctx.peaks.push(v));
      return { gain, connect: (next: unknown) => next, disconnect: vi.fn() };
    },
  };
  return ctx;
}

describe("ses odası giriş sesi", () => {
  it("dokunuşta açılan bağlamda iki notalı ses çalar; seviye ses ayarına bağlı", () => {
    const ctx = fakeContext();
    const chime = new VoiceChime(
      () => ctx as unknown as AudioContext,
      () => 0.5,
    );
    chime.prime();
    chime.join();
    expect(ctx.oscillators).toHaveLength(2);
    // Yükselen iki nota.
    const [a, b] = ctx.oscillators.map(
      (o) => o.frequency.setValueAtTime.mock.calls[0]![0] as number,
    );
    expect(b!).toBeGreaterThan(a!);
    // Seviye: 0,16 × kazanç(0,5) = 0,04.
    expect(ctx.peaks[0]).toBeCloseTo(0.04);
  });

  it("aynı anda birkaç kişi girince tek ses; biraz sonra yine çalar", () => {
    const ctx = fakeContext();
    const chime = new VoiceChime(
      () => ctx as unknown as AudioContext,
      () => 1,
    );
    chime.prime();
    chime.join();
    chime.join();
    expect(ctx.oscillators).toHaveLength(2);
    ctx.currentTime = 1;
    chime.join();
    expect(ctx.oscillators).toHaveLength(4);
  });

  it("çıkış sesi girişin tersi: inen iki nota; aynı anda giriş ve çıkış olursa tek ses", () => {
    const ctx = fakeContext();
    const chime = new VoiceChime(
      () => ctx as unknown as AudioContext,
      () => 1,
    );
    chime.prime();
    chime.leave();
    chime.join();
    expect(ctx.oscillators).toHaveLength(2);
    const [a, b] = ctx.oscillators.map(
      (o) => o.frequency.setValueAtTime.mock.calls[0]![0] as number,
    );
    expect(b!).toBeLessThan(a!);
  });

  it("dokunuş olmadan, bağlam askıdayken ya da ses sıfırken çalmaz", () => {
    const create = vi.fn(() => fakeContext("suspended") as unknown as AudioContext);
    const silent = new VoiceChime(create, () => 1);
    silent.join();
    expect(create).not.toHaveBeenCalled();

    const ctx = fakeContext("suspended");
    ctx.resume.mockImplementation(() => new Promise(() => undefined));
    const waiting = new VoiceChime(
      () => ctx as unknown as AudioContext,
      () => 1,
    );
    waiting.prime();
    waiting.join();
    expect(ctx.resume).toHaveBeenCalled();
    expect(ctx.oscillators).toHaveLength(0);

    const muted = fakeContext();
    const zero = new VoiceChime(
      () => muted as unknown as AudioContext,
      () => 0,
    );
    zero.prime();
    zero.join();
    expect(muted.oscillators).toHaveLength(0);
  });

  it("tarayıcıda ses bağlamı yoksa sessizce geçer", () => {
    const chime = new VoiceChime(
      () => null,
      () => 1,
    );
    expect(() => {
      chime.prime();
      chime.join();
    }).not.toThrow();
  });
});
