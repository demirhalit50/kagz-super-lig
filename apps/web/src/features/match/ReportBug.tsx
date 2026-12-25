import { BUG_KINDS, BUG_NOTE_MAX, type BugKind } from "@kagz/shared";
import { Bug } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { useReportBug } from "@/hooks/queries";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export const BUG_LABELS: Record<BugKind, string> = {
  ball: "Top",
  player: "Oyuncu",
  rule: "Kural (ofsayt, faul)",
  sound: "Ses",
  slow: "Takılıyor",
  other: "Başka",
};

/**
 * "Hata bildir" (Burak, 2026-12-25): dokunulduğu anın maçı ve dakikası kendiliğinden eklenir; bir
 * tür seçmek yeter, yazı isteğe bağlıdır.
 */
export function ReportBug({
  fixtureId,
  second,
  minute,
  view,
  className,
}: {
  fixtureId: string;
  second: number;
  minute: string;
  view: "3d" | "2d";
  className?: string;
}) {
  // Pencere açıkken maç akmaya devam eder: düğmeye basılan an saklanır.
  const [at, setAt] = useState<{ second: number; minute: string } | null>(null);
  const [kind, setKind] = useState<BugKind | null>(null);
  const [note, setNote] = useState("");
  const send = useReportBug();
  const close = () => {
    setAt(null);
    setKind(null);
    setNote("");
    send.reset();
  };
  return (
    <>
      <button
        type="button"
        aria-label="Hata bildir"
        onClick={() => setAt({ second: Math.max(0, second), minute })}
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-slate-950/70 text-white/80",
          className,
        )}
      >
        <Bug className="size-5" aria-hidden />
      </button>
      {at &&
        createPortal(
          <ActionSheet
            title={`Hata bildir · ${at.minute}`}
            submitLabel="Gönder"
            submitting={send.isPending}
            canSubmit={kind !== null}
            publicLog={false}
            error={send.error ? "Gönderilemedi, tekrar dene." : null}
            onClose={close}
            onSubmit={() =>
              send.mutate(
                { fixtureId, second: at.second, kind: kind!, note: note.trim(), view },
                {
                  onSuccess: () => {
                    close();
                    toast("Bildirdin, teşekkürler.");
                  },
                },
              )
            }
          >
            <div
              role="group"
              aria-label="Neyde hata var?"
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              {BUG_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "min-h-11 rounded-lg border px-2 text-sm font-medium",
                    kind === k ? "border-home bg-home/15 text-foreground" : "border-border",
                  )}
                >
                  {BUG_LABELS[k]}
                </button>
              ))}
            </div>
            <textarea
              aria-label="Ne gördün? (isteğe bağlı)"
              placeholder="Ne gördün? (isteğe bağlı)"
              className={cn(fieldClass, "min-h-16 sm:min-h-11")}
              maxLength={BUG_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </ActionSheet>,
          document.body,
        )}
    </>
  );
}
