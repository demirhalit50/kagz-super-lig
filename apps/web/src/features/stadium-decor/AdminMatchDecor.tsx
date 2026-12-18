import {
  ADMIN_REASON_MIN,
  DECOR_PLACE_LABELS,
  DECOR_PLACES,
  type MatchSideDecor,
} from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminClearDecor, useMatchDecor } from "@/hooks/queries";

/**
 * Admin: maçın stadyum süslerindeki yazıları ve özel pankart görselini gerekçeyle siler. Silinen
 * yazı kulübün seçiminden ve oynanmış maçların kopyalarından da kalkar (işlem kaydına düşer).
 */
export function AdminMatchDecor({
  fixtureId,
  names,
}: {
  fixtureId: string;
  names: { home: string; away: string };
}) {
  const decor = useMatchDecor(fixtureId);
  const clear = useAdminClearDecor();
  const [reason, setReason] = useState("");
  const ok = reason.trim().length >= ADMIN_REASON_MIN;
  const sides = (["home", "away"] as const)
    .map((s) => [s, decor.data?.[s]] as const)
    .filter((x): x is readonly ["home" | "away", MatchSideDecor] => !!x[1]);
  const rows = sides.flatMap(([side, d]) => [
    ...DECOR_PLACES.filter((p) => d.decor[p]?.text).map((p) => ({
      key: `${side}-${p}`,
      clubId: d.clubId,
      team: names[side],
      label: DECOR_PLACE_LABELS[p],
      text: d.decor[p]!.text!,
      target: p as (typeof DECOR_PLACES)[number] | "image",
    })),
    ...(d.customBannerUrl
      ? [
          {
            key: `${side}-image`,
            clubId: d.clubId,
            team: names[side],
            label: "Özel pankart görseli",
            text: null,
            target: "image" as const,
          },
        ]
      : []),
  ]);
  if (rows.length === 0) return null;
  return (
    <section
      aria-label="Stadyum süslerini denetle (admin)"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 text-sm"
    >
      <h2 className="font-medium">Stadyum süsleri (admin)</h2>
      <Input
        aria-label="Silme gerekçesi"
        placeholder="Gerekçe"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {!ok && reason.length > 0 && (
        <p className="text-xs text-muted">En az {ADMIN_REASON_MIN} karakter.</p>
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">
                {r.team} · {r.label}
              </span>
              {r.text && <span className="block truncate">{r.text}</span>}
            </span>
            <Button
              variant="outline"
              className="h-11"
              disabled={!ok || clear.isPending}
              onClick={() =>
                clear.mutate({ clubId: r.clubId, target: r.target, reason: reason.trim() })
              }
            >
              Sil
            </Button>
          </li>
        ))}
      </ul>
      {clear.error && (
        <p role="alert" className="text-danger">
          {clear.error.message}
        </p>
      )}
    </section>
  );
}
