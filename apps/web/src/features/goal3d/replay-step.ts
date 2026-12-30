// Yalnızca yerel klipler. Canlı maç saatinin adımına uygulanmaz.
export function replayStepper() {
  let last: number | undefined;
  let debt = 0;
  let slow = 0;
  return (now: number, active: boolean, reset = false) => {
    const elapsed = last === undefined ? 0 : now - last;
    last = now;
    if (reset || !active || elapsed <= 0) {
      slow = debt = 0;
      return 0;
    }
    // Tek bir derleme takılmasını yumuşat. Sürekli 20 FPS altındaysa
    // her kareyi 50 ms saymak klibi ve kaydı dakikalara uzatıyor.
    slow = elapsed > 50 ? slow + 1 : 0;
    if (slow >= 3) {
      debt = 0;
      return Math.min(500, elapsed) / 1000;
    }
    // Uzun bir kareyi tek seferde atlamak yerine birkaç kareye dağıt.
    const pay = Math.min(debt, elapsed * 0.12);
    const step = Math.min(50, elapsed + pay);
    debt = Math.min(100, Math.max(0, debt + elapsed - step));
    return step / 1000;
  };
}
