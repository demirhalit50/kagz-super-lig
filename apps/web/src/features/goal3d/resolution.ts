/** Pencere boyutu değişmedikçe aynı piksel bütçesi. CSS çözünürlüğünün altına inme. */
export function fieldScale(width: number, height: number, dpr: number, low: boolean, step = 0) {
  const floor = Math.min(dpr, 1);
  const px = Math.max(1, width * height);
  const best = low
    ? Math.min(dpr, 2, Math.sqrt(1300000 / px))
    : Math.min(Math.max(1.5, dpr), 2, Math.sqrt(3200000 / px));
  return Math.max(floor, Math.round(best * 0.8 ** step * 100) / 100);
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

  sample(now: number, low: boolean, maxStep: number) {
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
    // İlk düşüşten sonra 1 ms tolerans, sınırda tekrar tekrar düşmeyi önler.
    const budget = low ? 40 : this.step ? 21 : 20;
    if (ms > budget && this.step < maxStep) {
      // Başarısız yükseltmeden sonra yeniden denemeyi geciktir.
      if (this.promoted && now - this.wait < 5000)
        this.recoveryWindows = Math.min(30, this.recoveryWindows * 2);
      this.step++;
      this.promoted = false;
    } else if (this.step && this.healthy >= this.recoveryWindows) {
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
