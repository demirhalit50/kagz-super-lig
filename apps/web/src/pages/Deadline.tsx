export function Deadline({ remaining }: { remaining: number }) {
  if (!(remaining > 0 && remaining <= 86400000)) return null;
  const t = Math.ceil(remaining / 1000);
  return (
    <section
      style={{
        background: "linear-gradient(112deg,#100f27,#521c32)",
        padding: 18,
        borderRadius: 14,
        color: "white",
        border: "1px solid #9c4054",
        fontFamily: "Inter,sans-serif",
      }}
    >
      <div style={{ color: "#ffb8a8", fontSize: 12, fontWeight: 900, letterSpacing: 2 }}>
        TRANSFER MERKEZİ / SON GÜN
      </div>
      <div
        style={{
          display: "flex",
          gap: 12,
          alignItems: "center",
          flexWrap: "wrap",
          margin: "10px 0",
        }}
      >
        {[Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((v, i) => (
          <div
            key={i}
            style={{
              display: "grid",
              background: "#100f27ad",
              minWidth: 58,
              padding: "6px 12px",
              textAlign: "center",
              borderRadius: 8,
            }}
          >
            <b style={{ fontSize: 30, fontVariantNumeric: "tabular-nums" }}>
              {String(v).padStart(2, "0")}
            </b>
            <span style={{ color: "#ffb8a8", fontSize: 11 }}>
              {["SAAT", "DAKİKA", "SANİYE"][i]}
            </span>
          </div>
        ))}
      </div>
      <small>
        Planlanan kapanışa kalan süre. Uzatılan teklifler için oyuncu kartındaki süre geçerlidir.
      </small>
    </section>
  );
}
