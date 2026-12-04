import {
  ApiRequestError,
  colorsClash,
  KIT_COLLAR_LABELS,
  KIT_COLLARS,
  KIT_IMAGE_MAX_BYTES,
  KIT_IMAGE_SIZE,
  KIT_KIND_LABELS,
  KIT_KINDS,
  KIT_PATTERN_LABELS,
  KIT_PATTERNS,
  kitPrompt,
  type AwayKitTemplate,
  type Club,
  type HomeKitTemplate,
  type KitDesign,
  type KitKind,
  type KitStatus,
} from "@kagz/shared";
import { ChevronLeft, Copy, ImageUp, Save, Trash2 } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { KitView } from "@/components/Kit";
import { Button } from "@/components/ui/button";
import { ColorField } from "@/features/club/ClubIdentityForm";
import {
  useClub,
  useInterim,
  useKitStatus,
  useMe,
  useRemoveKitImage,
  useSetKitImage,
  useSetKits,
} from "@/hooks/queries";
import { bytesToBase64, checkCrestImage, readFileBytes } from "@/lib/png";
import { cn } from "@/lib/utils";
import { ErrorNote, OptionButton, OptionGroup } from "./CrestPage";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

const MAX_KB = KIT_IMAGE_MAX_BYTES / 1024;
const IMAGE_RULE = `${KIT_IMAGE_SIZE}×${KIT_IMAGE_SIZE} piksel PNG, en fazla ${MAX_KB} KB`;

export function kitErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "kit_change_limit") return "Formalar bu sezon zaten değişti.";
    if (err.code === "kit_too_close") {
      return "Deplasman formasının zemini iç saha formasına çok yakın. Daha farklı bir renk seç.";
    }
    if (err.code === "bad_kit_image") return `Görsel kurallara uymuyor (${IMAGE_RULE}).`;
    if (err.code === "no_club") return "Önce bir kulübün olmalı.";
  }
  return "Forma kaydedilemedi. Biraz sonra tekrar dene.";
}

const homeTemplate = (k: KitDesign): HomeKitTemplate => ({
  pattern: k.pattern,
  sleeveColor: k.sleeveColor,
  collar: k.collar,
  numberColor: k.numberColor,
});
const awayTemplate = (k: KitDesign): AwayKitTemplate => ({
  ...homeTemplate(k),
  base: k.base,
  patternColor: k.patternColor,
});

function StatusLine({ status }: { status: KitStatus }) {
  const interim = useInterim();
  const text = interim
    ? "Lig ara dönemde: formaları sınırsız değiştirebilirsin, sezonluk hakkın harcanmaz."
    : status.canChange
      ? "İki formayı birlikte bu sezon bir kez değiştirebilirsin. İlk tasarım hakkı harcamaz; görsel yüklemek de harcamaz."
      : `Formaların bu sezon değişti. ${status.nextChangeSeason}. sezonda yeniden değiştirebilirsin. Görsel yine yüklenebilir.`;
  return (
    <p role="status" className="text-sm text-muted">
      {text}
    </p>
  );
}

/** Formanın vitrini: yüklenen görsel varsa o, yoksa şablon. */
export function KitShowcase({
  kit,
  label,
  className,
}: {
  kit: KitDesign;
  label: string;
  className?: string;
}) {
  return kit.imageUrl ? (
    <img src={kit.imageUrl} alt={label} className={cn("object-contain", className)} />
  ) : (
    <KitView kit={kit} number={10} className={cn("text-foreground", className)} title={label} />
  );
}

function ImageSection({ club, kind, kit }: { club: Club; kind: KitKind; kit: KitDesign }) {
  const [picked, setPicked] = useState<{ base64: string; preview: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const upload = useSetKitImage();
  const remove = useRemoveKitImage();
  const prompt = kitPrompt(club, kind, kit);
  const inputId = `kit-file-${kind}`;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPicked(null);
    setProblem(null);
    if (!file) return;
    const bytes = await readFileBytes(file);
    if (checkCrestImage(bytes)) {
      setProblem(`Görsel kurallara uymuyor (${IMAGE_RULE}).`);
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

  const err = upload.error ?? remove.error;
  const message = problem ?? (err ? kitErrorMessage(err) : null);
  return (
    <section
      aria-label={`${KIT_KIND_LABELS[kind]} forması görseli`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="font-semibold">Kendi tasarımın (isteğe bağlı)</h2>
      <p className="text-sm text-muted">
        Yüklenen görsel kulüp sayfasında vitrin olarak görünür; maçta yukarıdaki şablon giyilir.
        Kare, şeffaf arka planlı {IMAGE_RULE}. Uygunsuz görseli admin kaldırabilir.
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`kit-prompt-${kind}`} className="text-sm font-medium">
          Claude ya da ChatGPT için hazır istem
        </label>
        <textarea
          id={`kit-prompt-${kind}`}
          readOnly
          value={prompt}
          rows={6}
          className="rounded-md border border-border bg-background p-2 text-sm"
        />
        <Button type="button" variant="outline" onClick={() => void copy()}>
          <Copy /> {copied ? "Kopyalandı" : "İstemi kopyala"}
        </Button>
      </div>
      <label
        htmlFor={inputId}
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-sm"
      >
        <ImageUp className="size-5" aria-hidden /> PNG dosyası seç
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/png"
        className="sr-only"
        onChange={(e) => void onFile(e)}
      />
      {picked && (
        <div className="flex justify-center">
          <img src={picked.preview} alt="Yüklenecek forma" className="size-28 object-contain" />
        </div>
      )}
      {message && <ErrorNote>{message}</ErrorNote>}
      {picked && (
        <Button
          type="button"
          disabled={upload.isPending}
          onClick={() =>
            upload.mutate({ kind, pngBase64: picked.base64 }, { onSuccess: () => setPicked(null) })
          }
        >
          <ImageUp /> {upload.isPending ? "Yükleniyor…" : "Görseli yükle"}
        </Button>
      )}
      {kit.imageUrl && !picked && (
        <Button
          type="button"
          variant="outline"
          disabled={remove.isPending}
          onClick={() => remove.mutate(kind)}
        >
          <Trash2 /> Görseli kaldır
        </Button>
      )}
    </section>
  );
}

function KitEditor({ club, status }: { club: Club; status: KitStatus }) {
  const [kind, setKind] = useState<KitKind>("home");
  const [home, setHome] = useState<HomeKitTemplate>(() => homeTemplate(status.kits.home));
  const [away, setAway] = useState<AwayKitTemplate>(() => awayTemplate(status.kits.away));
  const [saved, setSaved] = useState(false);
  const save = useSetKits();

  const designs: Record<KitKind, KitDesign> = {
    home: {
      ...home,
      base: club.primaryColor,
      patternColor: club.secondaryColor,
      ...(status.kits.home.imageUrl ? { imageUrl: status.kits.home.imageUrl } : {}),
    },
    away: {
      ...away,
      ...(status.kits.away.imageUrl ? { imageUrl: status.kits.away.imageUrl } : {}),
    },
  };
  const kit = designs[kind];
  const tooClose = colorsClash(away.base, club.primaryColor);
  const edit = (patch: Partial<AwayKitTemplate>) => {
    setSaved(false);
    if (kind === "home") setHome((h) => ({ ...h, ...patch }));
    else setAway((a) => ({ ...a, ...patch }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Forma" className="grid grid-cols-2 gap-2">
        {KIT_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-md border p-2 text-sm font-medium",
              kind === k ? "border-home bg-home/15 text-home" : "border-border",
            )}
          >
            <KitView kit={designs[k]} className="size-8 shrink-0 text-foreground" />
            {KIT_KIND_LABELS[k]}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-center gap-4 rounded-lg border border-border bg-surface p-4">
        <KitView
          kit={kit}
          number={10}
          className="size-32 text-foreground"
          title={`${KIT_KIND_LABELS[kind]} forması önizlemesi`}
        />
        {kit.imageUrl && (
          <img
            src={kit.imageUrl}
            alt={`${KIT_KIND_LABELS[kind]} forması görseli`}
            className="size-24 object-contain"
          />
        )}
      </div>
      <StatusLine status={status} />

      {status.canChange && (
        <section
          aria-label="Forma şablonu"
          className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
        >
          {kind === "home" ? (
            <p className="text-sm text-muted">
              İç saha formasının zemini kulübün ana rengi, deseni ikinci rengidir.
            </p>
          ) : (
            <>
              <ColorField
                id="kit-away-base"
                label="Zemin rengi"
                value={away.base}
                onChange={(base) => edit({ base })}
              />
              <ColorField
                id="kit-away-pattern"
                label="Desen rengi"
                value={away.patternColor}
                onChange={(patternColor) => edit({ patternColor })}
              />
              {tooClose && (
                <ErrorNote>
                  Zemin iç saha formasına çok yakın: maçta iki takım karışır. Daha farklı bir renk
                  seç.
                </ErrorNote>
              )}
            </>
          )}
          <OptionGroup label="Desen">
            {KIT_PATTERNS.map((p) => (
              <OptionButton
                key={p}
                checked={kit.pattern === p}
                label={KIT_PATTERN_LABELS[p]}
                onClick={() => edit({ pattern: p })}
              >
                <KitView kit={{ ...kit, pattern: p }} className="size-9 text-foreground" />
              </OptionButton>
            ))}
          </OptionGroup>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Yaka</span>
            <div role="radiogroup" aria-label="Yaka" className="grid grid-cols-3 gap-2">
              {KIT_COLLARS.map((c) => (
                <OptionButton
                  key={c}
                  checked={kit.collar === c}
                  label={KIT_COLLAR_LABELS[c]}
                  onClick={() => edit({ collar: c })}
                >
                  <KitView kit={{ ...kit, collar: c }} className="size-9 text-foreground" />
                </OptionButton>
              ))}
            </div>
          </div>
          <ColorField
            id={`kit-${kind}-sleeve`}
            label="Kol rengi"
            value={kit.sleeveColor}
            onChange={(sleeveColor) => edit({ sleeveColor })}
          />
          <ColorField
            id={`kit-${kind}-number`}
            label="Numara rengi"
            value={kit.numberColor}
            onChange={(numberColor) => edit({ numberColor })}
          />
          {save.error && <ErrorNote>{kitErrorMessage(save.error)}</ErrorNote>}
          {saved && (
            <p
              role="status"
              className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm"
            >
              Formalar kaydedildi.
            </p>
          )}
          <Button
            type="button"
            disabled={save.isPending || tooClose}
            onClick={() => save.mutate({ home, away }, { onSuccess: () => setSaved(true) })}
          >
            <Save /> {save.isPending ? "Kaydediliyor…" : "İki formayı kaydet"}
          </Button>
        </section>
      )}

      <ImageSection key={kind} club={club} kind={kind} kit={kit} />
    </div>
  );
}

/** Kulüp formaları (GAME_DESIGN › Forma tasarımı): iç saha ve deplasman, şablon + görsel. */
export function KitPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const club = useClub(clubId);
  const status = useKitStatus(!!clubId);

  const header = (
    <>
      <Link to="/club" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ChevronLeft className="size-4" aria-hidden /> Kulübüm
      </Link>
      <PageTitle>Formalar</PageTitle>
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
  return (
    <div className="flex flex-col gap-4">
      {header}
      <KitEditor club={club.data.club} status={status.data} />
    </div>
  );
}
