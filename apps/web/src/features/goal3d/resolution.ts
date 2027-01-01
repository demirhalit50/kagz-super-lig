/** WebGL'de normal başlangıç 1440p üstü. 4K için önce kararlı kare süresi bekle. */
export function fieldScale(width: number, height: number, dpr: number, low: boolean, step = 0) {
  const px = Math.max(1, width * height);
  const budget = low ? 2_073_600 : step < 0 ? 8_294_400 : 4_665_600;
  const limit = low ? Math.min(2, Math.max(1.25, dpr)) : 2;
  const best = Math.min(limit, Math.sqrt(budget / px));
  return Math.max(1, Math.floor(best * 0.8 ** Math.max(0, step) * 100) / 100);
}

/** CPU'da tam kare kopyanın maliyeti piksel sayısıyla artar. */
export function softwareScale(width: number, height: number, dpr: number, step: number) {
  const budget = step === 0 ? 2_073_600 : step === 1 ? 1_440_000 : 921_600;
  return Math.min(2, Math.max(1.5, dpr), Math.sqrt(budget / Math.max(1, width * height)));
}

/** 24 cm başın çizim tamponundaki yüksekliği. Dar görüş açısında ayrıntıyı koru. */
export function faceDetailDistance(
  height: number,
  projectionY: number,
  base: number,
  low: boolean,
) {
  const distance = (height * 0.12 * projectionY) / (low ? 24 : 18);
  return Math.max(base, Math.min(low ? 26 : 44, distance));
}

/** Yalnızca çizim sıklığına bakar. Maç saatinden bağımsızdır. */
export class ResolutionPace {
  step = 0;
  private last = 0;
  private elapsed = 0;
  private frames = 0;
  private healthy = 0;
  private wait = 0;
  private recoveryWindows = 4;
  private promoted = false;

  reset() {
    this.promoted = false;
    this.recoveryWindows = 4;
    this.last = this.frames = this.elapsed = this.healthy = this.wait = 0;
  }

  sample(now: number, low: boolean, maxStep: number, minStep = 0) {
    const dt = now - this.last;
    if (!this.last || dt <= 0 || dt > 1500) {
      this.reset();
      this.last = now;
      return false;
    }
    this.last = now;
    if (now < this.wait) return false;
    // Bir kerelik derleme veya tampon ayırma tüm pencereyi bozmasın.
    this.elapsed += Math.min(dt, 100);
    this.frames++;
    if (this.elapsed < 2000) return false;

    const ms = this.elapsed / this.frames;
    this.frames = this.elapsed = 0;
    this.healthy = ms <= (low ? 34 : 18) ? this.healthy + 1 : 0;
    if (ms > (low ? 40 : 24) && this.step < maxStep) {
      // Başarısız yükseltmeden sonra yeniden denemeyi geciktir.
      if (this.promoted && now - this.wait < 5000)
        this.recoveryWindows = Math.min(30, this.recoveryWindows * 2);
      this.step++;
      this.promoted = false;
    } else if (this.step > minStep && this.healthy >= this.recoveryWindows) {
      this.step--;
      this.promoted = true;
    } else {
      if (this.healthy >= 30) this.recoveryWindows = 4;
      return false;
    }
    this.healthy = 0;
    this.wait = now + 2500;
    return true;
  }
}
