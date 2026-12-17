import {
  ApiRequestError,
  CREST_IMAGE_MAX_BYTES,
  CREST_IMAGE_SIZE,
  CREST_SHAPE_LABELS,
  CREST_SHAPES,
  CREST_SYMBOL_LABELS,
  CREST_SYMBOLS,
  crestPrompt,
  type Club,
  type CrestShape,
  type CrestStatus,
  type CrestSymbol,
} from "@kagz/shared";
import { ChevronLeft, Copy, ImageUp, Save } from "lucide-react";
import { useState, type ChangeEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { CrestTemplateView, CrestView } from "@/components/Crest";
import { Button } from "@/components/ui/button";
import { useClub, useCrestStatus, useInterim, useMe, useSetCrest } from "@/hooks/queries";
import { bytesToBase64, checkCrestImage, readFileBytes, type CrestImageProblem } from "@/lib/png";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";
import { readablePair } from "@/lib/contrast";

const MAX_KB = CREST_IMAGE_MAX_BYTES / 1024;

const IMAGE_PROBLEMS: Record<CrestImageProblem, string> = {
  not_png: "Dosya PNG değil.",
  too_big: `Dosya en fazla ${MAX_KB} KB olabilir.`,
  wrong_size: `Görsel ${CREST_IMAGE_SIZE}×${CREST_IMAGE_SIZE} piksel olmalı.`,
};

export function crestErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "crest_change_limit") return "Arma bu sezon zaten değişti.";
    if (err.code === "bad_crest_image") {
      return `Görsel kurallara uymuyor (${CREST_IMAGE_SIZE}×${CREST_IMAGE_SIZE} PNG, en fazla ${MAX_KB} KB).`;
    }
    if (err.code === "no_club") return "Önce bir kulübün olmalı.";
  }
  return "Arma kaydedilemedi. Biraz sonra tekrar dene.";
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
      {children}
    </p>
  );
}

export function OptionGroup({
  label,
  wide = false,
  children,
}: {
  label: string;
  /** Beş seçenek telefonda tek satır. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn("grid gap-2", wide ? "grid-cols-5" : "grid-cols-4 sm:grid-cols-8")}
      >
        {children}
      </div>
    </div>
  );
}

export function OptionButton({
  checked,
  label,
  onClick,
  children,
}: {
  checked: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex min-h-11 flex-col items-center gap-1 rounded-md border p-1.5 text-[11px] font-medium",
        checked ? "border-home bg-home/15 text-home" : "border-border hover:bg-surface-2",
      )}
    >
      {children}
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

function StatusLine({ status }: { status: CrestStatus }) {
  const interim = useInterim();
  let text: string;
  if (interim) {
    text = "Lig ara dönemde: sınırsız değiştirebilirsin, sezonluk hakkın harcanmaz.";
  } else if (!status.canChange) {
    text = `Arman bu sezon değişti. ${status.nextChangeSeason}. sezonda yeniden değiştirebilirsin.`;
  } else if (status.crest) {
    text = "Armanı bu sezon bir kez değiştirebilirsin.";
  } else {
    text = "Henüz arman yok. İlk seçim değişiklik hakkını harcamaz.";
  }
  return (
    <p role="status" className="text-sm text-muted">
      {text}
    </p>
  );
}

function TemplatePicker({ club, onSaved }: { club: Club; onSaved: () => void }) {
  const start = club.crest?.kind === "template" ? club.crest : null;
  const [shape, setShape] = useState<CrestShape>(start?.shape ?? "shield");
  const [symbol, setSymbol] = useState<CrestSymbol>(start?.symbol ?? "ball");
  const save = useSetCrest();
  const colors = {
    primary: club.primaryColor,
    secondary: club.secondaryColor,
    shortName: club.shortName,
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center">
        <CrestTemplateView
          shape={shape}
          symbol={symbol}
          {...colors}
          className="size-28"
          title="Şablon önizlemesi"
        />
      </div>
      <OptionGroup label="Şekil" wide>
        {CREST_SHAPES.map((s) => (
          <OptionButton
            key={s}
            checked={shape === s}
            label={CREST_SHAPE_LABELS[s]}
            onClick={() => setShape(s)}
          >
            <CrestTemplateView shape={s} symbol={symbol} {...colors} className="size-9" />
          </OptionButton>
        ))}
      </OptionGroup>
      <OptionGroup label="Sembol">
        {CREST_SYMBOLS.map((s) => (
          <OptionButton
            key={s}
            checked={symbol === s}
            label={CREST_SYMBOL_LABELS[s]}
            onClick={() => setSymbol(s)}
          >
            <CrestTemplateView shape={shape} symbol={s} {...colors} className="size-9" />
          </OptionButton>
        ))}
      </OptionGroup>
      {save.error && <ErrorNote>{crestErrorMessage(save.error)}</ErrorNote>}
      <Button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate({ kind: "template", shape, symbol }, { onSuccess: onSaved })}
      >
        <Save /> {save.isPending ? "Kaydediliyor…" : "Armayı kaydet"}
      </Button>
    </div>
  );
}

function ImageUpload({ club, onSaved }: { club: Club; onSaved: () => void }) {
  const [picked, setPicked] = useState<{ base64: string; preview: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const save = useSetCrest();
  const prompt = crestPrompt(club);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPicked(null);
    setProblem(null);
    if (!file) return;
    const bytes = await readFileBytes(file);
    const bad = checkCrestImage(bytes);
    if (bad) {
      setProblem(IMAGE_PROBLEMS[bad]);
      return;
    }
    const base64 = bytesToBase64(bytes);
    setPicked({ base64, preview: `data:image/png;base64,${base64}` });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const message = problem ?? (save.error ? crestErrorMessage(save.error) : null);
  return (
    <div className="flex flex-col gap-4">
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>
          Kare, {CREST_IMAGE_SIZE}×{CREST_IMAGE_SIZE} piksel, şeffaf arka planlı PNG
        </li>
        <li>En fazla {MAX_KB} KB</li>
        <li>Yüklenen arma hemen görünür; uygunsuz görseli admin kaldırabilir.</li>
      </ul>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="crest-prompt" className="text-sm font-medium">
          Claude ya da ChatGPT için hazır istem
        </label>
        <textarea
          id="crest-prompt"
          readOnly
          value={prompt}
          rows={6}
          className="rounded-md border border-border bg-surface p-2 text-sm"
        />
        <Button type="button" variant="outline" onClick={() => void copy()}>
          <Copy /> {copied ? "Kopyalandı" : "İstemi kopyala"}
        </Button>
      </div>
      <label
        htmlFor="crest-file"
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-sm"
      >
        <ImageUp className="size-5" aria-hidden /> PNG dosyası seç
      </label>
      <input
        id="crest-file"
        type="file"
        accept="image/png"
        className="sr-only"
        onChange={(e) => void onFile(e)}
      />
      {picked && (
        <div className="flex justify-center">
          <img src={picked.preview} alt="Yüklenecek arma" className="size-28 object-contain" />
        </div>
      )}
      {message && <ErrorNote>{message}</ErrorNote>}
      {picked && (
        <Button
          type="button"
          disabled={save.isPending}
          onClick={() =>
            save.mutate({ kind: "image", pngBase64: picked.base64 }, { onSuccess: onSaved })
          }
        >
          <ImageUp /> {save.isPending ? "Yükleniyor…" : "Armayı yükle"}
        </Button>
      )}
    </div>
  );
}

const MODES = [
  ["template", "Şablondan seç"],
  ["image", "Kendi tasarımım"],
] as const;

/** Kulüp arması (GAME_DESIGN › Kulüp arması): şablondan seç ya da kendi PNG'ni yükle. */
export function CrestPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const club = useClub(clubId);
  const status = useCrestStatus(!!clubId);
  const [mode, setMode] = useState<"template" | "image">("template");
  const [saved, setSaved] = useState(false);

  const header = (
    <>
      <Link to="/club" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ChevronLeft className="size-4" aria-hidden /> Kulübüm
      </Link>
      <PageTitle>Kulüp arması</PageTitle>
    </>
  );
  if (me.isLoading) return <LoadingList rows={3} />;
  if (!clubId) {
    return (
      <>
        {header}
        <NoClubPlaceholder />
      </>
    );
  }
  if (club.isLoading || status.isLoading) return <LoadingList rows={3} />;
  if (club.error) return <ErrorBox error={club.error} />;
  if (status.error) return <ErrorBox error={status.error} />;
  if (!club.data || !status.data) return null;
  const c = club.data.club;
  const s = status.data;

  return (
    <div className="flex flex-col gap-4">
      {header}
      <div className="flex items-center gap-4 rounded-lg border border-border bg-surface p-4">
        {s.crest ? (
          <CrestView crest={s.crest} club={c} className="size-16 shrink-0" title="Şu anki arma" />
        ) : (
          <span
            className="inline-flex h-12 w-16 shrink-0 items-center justify-center rounded-md font-display text-sm font-bold"
            style={readablePair(c.primaryColor, c.secondaryColor)}
          >
            {c.shortName}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate font-semibold">{c.name}</p>
          <StatusLine status={s} />
        </div>
      </div>
      {saved && (
        <p
          role="status"
          className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm"
        >
          Arma kaydedildi.
        </p>
      )}

      {s.canChange && (
        <>
          <div role="radiogroup" aria-label="Arma türü" className="grid grid-cols-2 gap-2">
            {MODES.map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "min-h-11 rounded-md border text-sm font-medium",
                  mode === m ? "border-home bg-home/15 text-home" : "border-border",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "template" ? (
            <TemplatePicker club={c} onSaved={() => setSaved(true)} />
          ) : (
            <ImageUpload club={c} onSaved={() => setSaved(true)} />
          )}
        </>
      )}
    </div>
  );
}
