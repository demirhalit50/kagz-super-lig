import {
  ApiRequestError,
  CreateClubBodySchema,
  KIT_PATTERN_LABELS,
  KIT_PATTERNS,
  type KitPattern,
} from "@kagz/shared";
import { Shirt } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Kit } from "@/components/Kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreateClub, useMe } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { LoadingList, NoClubPlaceholder, PageTitle } from "./common";

/** Telefonda renk seçici zor kullanıldığı için hazır renkler (yanında serbest seçim de var). */
const SWATCHES = [
  "#C62828",
  "#AD1457",
  "#6A1B9A",
  "#283593",
  "#1565C0",
  "#00838F",
  "#2E7D32",
  "#9E9D24",
  "#F9A825",
  "#EF6C00",
  "#4E342E",
  "#212121",
  "#FFFFFF",
];

export function createClubErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "club_name_taken") return "Bu ad ya da kısaltma başka bir kulüpte.";
    if (err.code === "user_has_club") return "Zaten bir kulübün var.";
    if (err.code === "league_full") return "Lig dolu; yeni kulüp kurulamıyor. Yöneticiye yaz.";
    if (err.code === "guest_cannot_own_club") return "Misafirler kulüp kuramaz.";
    if (err.status === 400) return "Bilgileri kontrol et.";
  }
  return "Kulüp kurulamadı. Biraz sonra tekrar dene.";
}

function ColorField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`${label}: ${c}`}
            aria-pressed={value.toUpperCase() === c}
            onClick={() => onChange(c)}
            className={cn(
              "size-11 rounded-md border border-border",
              value.toUpperCase() === c && "ring-2 ring-home ring-offset-2 ring-offset-background",
            )}
            style={{ background: c }}
          />
        ))}
        <label
          htmlFor={id}
          className="relative flex size-11 cursor-pointer items-center justify-center rounded-md border border-dashed border-border text-xs text-muted"
        >
          Diğer
          <input
            id={id}
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            aria-label={`${label}: başka renk`}
          />
        </label>
      </div>
    </fieldset>
  );
}

/**
 * Kulüp kurma (GAME_DESIGN › Kulüp kurma): kulübü olmayan menajer adı, kısaltmayı, stadyumu, iki
 * rengi ve forma tipini seçer. Kadroyu sunucu otomatik üretir.
 */
export function CreateClubPage() {
  const me = useMe();
  const navigate = useNavigate();
  const create = useCreateClub();
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [stadiumName, setStadiumName] = useState("");
  const [primaryColor, setPrimary] = useState("#1565C0");
  const [secondaryColor, setSecondary] = useState("#FFFFFF");
  const [kitPattern, setPattern] = useState<KitPattern>("plain");
  const [formError, setFormError] = useState<string | null>(null);

  const user = me.data?.user;
  if (me.isLoading) return <LoadingList rows={3} />;
  if (user?.clubId) return <Navigate to="/club" replace />;
  if (user?.role === "guest") {
    return (
      <>
        <PageTitle>Kulübünü kur</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = CreateClubBodySchema.safeParse({
      name,
      shortName: shortName.toLocaleUpperCase("tr"),
      stadiumName,
      primaryColor,
      secondaryColor,
      kitPattern,
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      setFormError(
        field === "shortName"
          ? "Kısaltma 2–4 harf olmalı."
          : field === "stadiumName"
            ? "Stadyum adı 2–40 karakter olmalı."
            : "Kulüp adı 2–40 karakter olmalı.",
      );
      return;
    }
    if (primaryColor.toUpperCase() === secondaryColor.toUpperCase()) {
      setFormError("İki renk farklı olmalı.");
      return;
    }
    setFormError(null);
    create.mutate(parsed.data, { onSuccess: () => navigate("/club", { replace: true }) });
  };

  const message = formError ?? (create.error ? createClubErrorMessage(create.error) : null);
  const preview = name.trim() || "Kulübün";

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Kulübünü kur</PageTitle>
      <p className="text-sm text-muted">
        Kulübünün adını, renklerini ve formasını seç. Oyuncuların lig ortalamasına yakın güçte
        otomatik oluşturulur. Ad ve renkler sonradan değişmez.
      </p>

      <div className="flex items-center gap-4 rounded-lg border border-border bg-surface p-4">
        <Kit
          primary={primaryColor}
          secondary={secondaryColor}
          pattern={kitPattern}
          className="size-20 shrink-0 text-foreground"
          title={`Forma önizlemesi: ${KIT_PATTERN_LABELS[kitPattern]}`}
        />
        <div className="min-w-0">
          <span
            className="inline-flex h-9 min-w-12 items-center justify-center rounded-md px-2 font-display text-xs font-bold"
            style={{ background: primaryColor, color: secondaryColor }}
          >
            {shortName.toLocaleUpperCase("tr") || "???"}
          </span>
          <p className="mt-1 truncate font-semibold">{preview}</p>
          <p className="truncate text-xs text-muted">{stadiumName.trim() || "Stadyum"}</p>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="club-name" className="text-sm font-medium">
            Kulüp adı
          </label>
          <Input
            id="club-name"
            autoComplete="off"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="club-short" className="text-sm font-medium">
              Kısaltma
            </label>
            <Input
              id="club-short"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={4}
              value={shortName}
              onChange={(e) => setShortName(e.target.value.toLocaleUpperCase("tr"))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="club-stadium" className="text-sm font-medium">
              Stadyum adı
            </label>
            <Input
              id="club-stadium"
              autoComplete="off"
              maxLength={40}
              value={stadiumName}
              onChange={(e) => setStadiumName(e.target.value)}
            />
          </div>
        </div>

        <ColorField id="club-primary" label="Ana renk" value={primaryColor} onChange={setPrimary} />
        <ColorField
          id="club-secondary"
          label="İkinci renk"
          value={secondaryColor}
          onChange={setSecondary}
        />

        <div className="flex flex-col gap-1.5">
          <span id="kit-pattern" className="text-sm font-medium">
            Forma tipi
          </span>
          <div role="radiogroup" aria-labelledby="kit-pattern" className="grid grid-cols-3 gap-2">
            {KIT_PATTERNS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={kitPattern === p}
                onClick={() => setPattern(p)}
                className={cn(
                  "flex min-h-11 flex-col items-center gap-1 rounded-md border p-2 text-xs font-medium",
                  kitPattern === p
                    ? "border-home bg-home/15 text-home"
                    : "border-border hover:bg-surface-2",
                )}
              >
                <Kit
                  primary={primaryColor}
                  secondary={secondaryColor}
                  pattern={p}
                  className="size-10 text-foreground"
                />
                {KIT_PATTERN_LABELS[p]}
              </button>
            ))}
          </div>
        </div>

        {message && (
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
          >
            {message}
          </p>
        )}
        <Button type="submit" disabled={create.isPending}>
          <Shirt /> {create.isPending ? "Kuruluyor…" : "Kulübü kur"}
        </Button>
      </form>
    </div>
  );
}
