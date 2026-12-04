import {
  ApiRequestError,
  MASCOT_ANIMAL_LABELS,
  MASCOT_ANIMALS,
  MASCOT_IMAGE_MAX_BYTES,
  MASCOT_IMAGE_SIZE,
  MASCOT_NAME_MAX,
  mascotPrompt,
  type Club,
  type MascotAnimal,
  type MascotStatus,
} from "@kagz/shared";
import { ChevronLeft, Copy, ImageUp, Save } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { MascotTemplateView, MascotView } from "@/components/Mascot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useClub, useInterim, useMascotStatus, useMe, useSetMascot } from "@/hooks/queries";
import { bytesToBase64, checkCrestImage, readFileBytes, type CrestImageProblem } from "@/lib/png";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";
import { ErrorNote, OptionButton } from "./CrestPage";

const MAX_KB = MASCOT_IMAGE_MAX_BYTES / 1024;

const IMAGE_PROBLEMS: Record<CrestImageProblem, string> = {
  not_png: "Dosya PNG değil.",
  too_big: `Dosya en fazla ${MAX_KB} KB olabilir.`,
  wrong_size: `Görsel ${MASCOT_IMAGE_SIZE}×${MASCOT_IMAGE_SIZE} piksel olmalı.`,
};

function mascotErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "mascot_change_limit") return "Maskot bu sezon zaten değişti.";
    if (err.code === "bad_mascot_image") {
      return `Görsel kurallara uymuyor (${MASCOT_IMAGE_SIZE}×${MASCOT_IMAGE_SIZE} PNG, en fazla ${MAX_KB} KB).`;
    }
    if (err.code === "no_club") return "Önce bir kulübün olmalı.";
  }
  return "Maskot kaydedilemedi. Biraz sonra tekrar dene.";
}

function StatusLine({ status }: { status: MascotStatus }) {
  const interim = useInterim();
  const text = interim
    ? "Lig ara dönemde: sınırsız değiştirebilirsin, sezonluk hakkın harcanmaz."
    : !status.canChange
      ? `Maskotun bu sezon değişti. ${status.nextChangeSeason}. sezonda yeniden değiştirebilirsin.`
      : status.mascot
        ? "Maskotunu bu sezon bir kez değiştirebilirsin."
        : "Henüz maskotun yok. İlk seçim değişiklik hakkını harcamaz.";
  return (
    <p role="status" className="text-sm text-muted">
      {text}
    </p>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="mascot-name" className="text-sm font-medium">
        Maskotun adı <span className="font-normal text-muted">(isteğe bağlı)</span>
      </label>
      <Input
        id="mascot-name"
        value={value}
        maxLength={MASCOT_NAME_MAX}
        placeholder="Ör. Kurt Kemal"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

const nameOf = (v: string) => (v.trim() ? { name: v.trim() } : {});

function TemplatePicker({ club, onSaved }: { club: Club; onSaved: () => void }) {
  const start = club.mascot?.kind === "template" ? club.mascot : null;
  const [animal, setAnimal] = useState<MascotAnimal>(start?.animal ?? "wolf");
  const [name, setName] = useState(club.mascot?.name ?? "");
  const save = useSetMascot();
  const colors = { primary: club.primaryColor, secondary: club.secondaryColor };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center">
        <MascotTemplateView animal={animal} {...colors} className="size-28" title="Önizleme" />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Hayvan</span>
        <div
          role="radiogroup"
          aria-label="Hayvan"
          className="grid grid-cols-4 gap-2 sm:grid-cols-8"
        >
          {MASCOT_ANIMALS.map((a) => (
            <OptionButton
              key={a}
              checked={animal === a}
              label={MASCOT_ANIMAL_LABELS[a]}
              onClick={() => setAnimal(a)}
            >
              <MascotTemplateView animal={a} {...colors} className="size-9" />
            </OptionButton>
          ))}
        </div>
      </div>
      <NameField value={name} onChange={setName} />
      {save.error && <ErrorNote>{mascotErrorMessage(save.error)}</ErrorNote>}
      <Button
        type="button"
        disabled={save.isPending}
        onClick={() =>
          save.mutate({ kind: "template", animal, ...nameOf(name) }, { onSuccess: onSaved })
        }
      >
        <Save /> {save.isPending ? "Kaydediliyor…" : "Maskotu kaydet"}
      </Button>
    </div>
  );
}

function ImageUpload({ club, onSaved }: { club: Club; onSaved: () => void }) {
  const [picked, setPicked] = useState<{ base64: string; preview: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState(club.mascot?.name ?? "");
  const save = useSetMascot();
  const prompt = mascotPrompt(club);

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

  const message = problem ?? (save.error ? mascotErrorMessage(save.error) : null);
  return (
    <div className="flex flex-col gap-4">
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>
          Kare, {MASCOT_IMAGE_SIZE}×{MASCOT_IMAGE_SIZE} piksel, şeffaf arka planlı PNG
        </li>
        <li>En fazla {MAX_KB} KB</li>
        <li>Yüklenen maskot hemen görünür; uygunsuz görseli admin kaldırabilir.</li>
      </ul>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="mascot-prompt" className="text-sm font-medium">
          Claude ya da ChatGPT için hazır istem
        </label>
        <textarea
          id="mascot-prompt"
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
        htmlFor="mascot-file"
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-sm"
      >
        <ImageUp className="size-5" aria-hidden /> PNG dosyası seç
      </label>
      <input
        id="mascot-file"
        type="file"
        accept="image/png"
        className="sr-only"
        onChange={(e) => void onFile(e)}
      />
      {picked && (
        <div className="flex justify-center">
          <img src={picked.preview} alt="Yüklenecek maskot" className="size-28 object-contain" />
        </div>
      )}
      <NameField value={name} onChange={setName} />
      {message && <ErrorNote>{message}</ErrorNote>}
      {picked && (
        <Button
          type="button"
          disabled={save.isPending}
          onClick={() =>
            save.mutate(
              { kind: "image", pngBase64: picked.base64, ...nameOf(name) },
              { onSuccess: onSaved },
            )
          }
        >
          <ImageUp /> {save.isPending ? "Yükleniyor…" : "Maskotu yükle"}
        </Button>
      )}
    </div>
  );
}

const MODES = [
  ["template", "Hazır hayvanlar"],
  ["image", "Kendi tasarımım"],
] as const;

/** Kulüp maskotu (GAME_DESIGN › Kulüp maskotu ve sloganı): hazır hayvan ya da kendi PNG'n. */
export function MascotPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const club = useClub(clubId);
  const status = useMascotStatus(!!clubId);
  const [mode, setMode] = useState<"template" | "image">("template");
  const [saved, setSaved] = useState(false);

  const header = (
    <>
      <Link to="/club" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ChevronLeft className="size-4" aria-hidden /> Kulübüm
      </Link>
      <PageTitle>Kulüp maskotu</PageTitle>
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
        {s.mascot ? (
          <MascotView mascot={s.mascot} club={c} className="size-16 shrink-0" />
        ) : (
          <span className="inline-flex size-16 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-border text-2xl text-muted">
            ?
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate font-semibold">{s.mascot?.name ?? c.name}</p>
          <StatusLine status={s} />
        </div>
      </div>
      {saved && (
        <p
          role="status"
          className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm"
        >
          Maskot kaydedildi.
        </p>
      )}

      {s.canChange && (
        <>
          <div role="radiogroup" aria-label="Maskot türü" className="grid grid-cols-2 gap-2">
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
