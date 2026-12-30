// Yalnızca yerel klipler. Canlı maç saatinin adımına uygulanmaz.
export function replayStepper() {
  let last: number | undefined;
  let debt = 0;
  return (now: number, active: boolean, reset = false) => {
    const elapsed = last === undefined ? 0 : Math.min(150, now - last);
    last = now;
    if (reset || !active || elapsed <= 0) {
      debt = 0;
      return 0;
    }
    // Uzun bir kareyi tek seferde atlamak yerine birkaç kareye dağıt.
    const pay = Math.min(debt, elapsed * 0.12);
    const step = Math.min(50, elapsed + pay);
    debt = Math.min(100, Math.max(0, debt + elapsed - step));
    return step / 1000;
  };
}
