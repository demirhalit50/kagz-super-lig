/** İki takımın değerini yan yana gösteren oranlı çubuk (ev sahibi solda). */
export function StatBar({
  label,
  home,
  away,
  suffix = "",
}: {
  label: string;
  home: number;
  away: number;
  suffix?: string;
}) {
  const total = home + away;
  const pct = total > 0 ? (100 * home) / total : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between tabular-nums">
        <span className="font-semibold text-home">
          {home}
          {suffix}
        </span>
        <span className="text-muted">{label}</span>
        <span className="font-semibold text-away">
          {away}
          {suffix}
        </span>
      </div>
      <div
        className={`flex h-2 overflow-hidden rounded-full ${total > 0 ? "bg-away" : "bg-surface-3"}`}
      >
        <div className="bg-home transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
