import {
  CreateClubBodySchema,
  KIT_PATTERN_LABELS,
  KIT_PATTERNS,
  type CreateClubBody,
  type KitPattern,
} from "@kagz/shared";
import { type ReactNode, useState, type FormEvent } from "react";
import { Kit } from "@/components/Kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { readablePair } from "@/lib/contrast";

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

export function ColorField({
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

export const DEFAULT_CLUB_IDENTITY: CreateClubBody = {
  name: "",
  shortName: "",
  stadiumName: "",
  primaryColor: "#1565C0",
  secondaryColor: "#FFFFFF",
  kitPattern: "plain",
};

/**
 * Kulüp adı, kısaltma, stadyum, iki renk ve forma tipi formu. Kulüp kurma ve ara dönemde kulüp
 * kimliğini değiştirme aynı formu kullanır; doğrulanmış değeri `onSubmit`'e verir.
 */
export function ClubIdentityForm({
  initial,
  submitLabel,
  pendingLabel,
  pending,
  disabled = false,
  serverError,
  onSubmit: submit,
}: {
  initial: CreateClubBody;
  submitLabel: ReactNode;
  pendingLabel: string;
  pending: boolean;
  disabled?: boolean;
  serverError: string | null;
  onSubmit: (body: CreateClubBody) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [shortName, setShortName] = useState(initial.shortName);
  const [stadiumName, setStadiumName] = useState(initial.stadiumName);
  const [primaryColor, setPrimary] = useState(initial.primaryColor);
  const [secondaryColor, setSecondary] = useState(initial.secondaryColor);
  const [kitPattern, setPattern] = useState<KitPattern>(initial.kitPattern);
  const [formError, setFormError] = useState<string | null>(null);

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
    submit(parsed.data);
  };

  const message = formError ?? serverError;
  const preview = name.trim() || "Kulübün";

  return (
    <>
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
            style={readablePair(primaryColor, secondaryColor)}
          >
            {shortName.toLocaleUpperCase("tr") || "???"}
          </span>
          <p className="mt-1 truncate font-semibold">{preview}</p>
          <p className="truncate text-xs text-muted">{stadiumName.trim() || "Stadyum"}</p>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <fieldset disabled={disabled} className="contents">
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

          <ColorField
            id="club-primary"
            label="Ana renk"
            value={primaryColor}
            onChange={setPrimary}
          />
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
        </fieldset>
        {message && (
          <p
            role="alert"
            className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
          >
            {message}
          </p>
        )}
        <Button type="submit" disabled={pending || disabled}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </form>
    </>
  );
}
