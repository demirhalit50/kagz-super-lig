import {
  BOT_STRENGTH_LABELS,
  BOT_STRENGTHS,
  botStrengthSettingKey,
  type AdminCreateBotClubBody,
  type BotStrength,
  type Club,
  type CreatedBotClub,
} from "@kagz/shared";
import { Bot, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminSettings, useClubs, useCreateBotClub } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";
import { DeleteClubSheet } from "./ClubTrash";

const HEX = /^#[0-9a-fA-F]{6}$/;

type Form = Omit<AdminCreateBotClubBody, "strength">;
const EMPTY: Form = {
  name: "",
  shortName: "",
  stadiumName: "",
  primaryColor: "#2E7D32",
  secondaryColor: "#FFFFFF",
};

/** Formu gövdeye çevirir; eksik ya da geçersiz alan varsa `null`. */
export function botClubBody(f: Form, strength: BotStrength): AdminCreateBotClubBody | null {
  const name = f.name.trim();
  const shortName = f.shortName.trim().toLocaleUpperCase("tr");
  const stadiumName = f.stadiumName.trim();
  if (name.length < 2 || stadiumName.length < 2) return null;
  if (shortName.length < 2 || shortName.length > 4) return null;
  if (!HEX.test(f.primaryColor) || !HEX.test(f.secondaryColor)) return null;
  return {
    name,
    shortName,
    stadiumName,
    primaryColor: f.primaryColor.toUpperCase(),
    secondaryColor: f.secondaryColor.toUpperCase(),
    strength,
  };
}

/** Bot takımlar: liste ve yeni bot oluşturma (güç seviyesiyle). */
export function BotClubsAdmin() {
  const clubs = useClubs();
  const bots = (clubs.data ?? []).filter((c) => c.isBot);
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CreatedBotClub | null>(null);
  const [deleting, setDeleting] = useState<Club | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bot takımlar</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Boş yerleri bot takımlar doldurur. Sezon sürerken oluşturulan bot, sonraki sezon lige ve
          kupaya katılır. Sezon başlamadan bot takım silinebilir; silinen takım çöp kutusuna gider.
        </p>
        {created && (
          <p role="status" className="text-success">
            {created.club.name} oluşturuldu: {created.playerCount} oyuncu, ilk 11 ortalaması{" "}
            {created.startingElevenAbility.toLocaleString("tr-TR")}. {created.joinsSeason}. sezon
            lige katılır.
          </p>
        )}
        <ul className="flex flex-col gap-1" aria-label="Bot takımlar">
          {bots.map((c) => (
            <li key={c.id} className="flex items-center gap-1">
              <Link
                to={`/clubs/${c.id}`}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 hover:bg-surface-2"
              >
                <span
                  className="size-3 shrink-0 rounded-full border border-border"
                  style={{ backgroundColor: c.primaryColor }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {c.joinsSeason ? (
                  <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
                    {c.joinsSeason}. sezon katılır
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-muted">{c.shortName}</span>
                )}
              </Link>
              {!c.ownerName && isFeatureReady("clubTrash") && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`${c.name} takımını sil`}
                  onClick={() => setDeleting(c)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
          {clubs.isSuccess && bots.length === 0 && <li className="text-muted">Bot takım yok.</li>}
        </ul>
        <Button className="self-start" onClick={() => setOpen(true)}>
          <Plus /> Bot takım oluştur
        </Button>
      </CardContent>
      {deleting && <DeleteClubSheet club={deleting} onClose={() => setDeleting(null)} />}
      {open && (
        <CreateBotSheet
          onClose={() => setOpen(false)}
          onCreated={(c) => {
            setCreated(c);
            setOpen(false);
          }}
        />
      )}
    </Card>
  );
}

function CreateBotSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (c: CreatedBotClub) => void;
}) {
  const create = useCreateBotClub();
  const settings = useAdminSettings(true);
  const [form, setForm] = useState<Form>(EMPTY);
  const [strength, setStrength] = useState<BotStrength>("average");
  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const body = botClubBody(form, strength);
  const target = (s: BotStrength) => {
    const v = settings.data?.find((x) => x.key === botStrengthSettingKey(s))?.value;
    return typeof v === "number" ? v : null;
  };

  const text = (label: string, k: "name" | "shortName" | "stadiumName", maxLength: number) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        className={fieldClass}
        value={form[k]}
        maxLength={maxLength}
        onChange={(e) => set(k, e.target.value)}
      />
    </label>
  );
  const color = (label: string, k: "primaryColor" | "secondaryColor") => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        type="color"
        className="h-11 w-full cursor-pointer rounded-md border border-border bg-background"
        value={HEX.test(form[k]) ? form[k] : "#000000"}
        onChange={(e) => set(k, e.target.value)}
      />
    </label>
  );

  return (
    <ActionSheet
      title="Bot takım oluştur"
      submitLabel="Oluştur"
      submitting={create.isPending}
      canSubmit={body !== null}
      error={adminErrorMessage(create.error)}
      onClose={onClose}
      onSubmit={() => body && create.mutate(body, { onSuccess: onCreated })}
    >
      {text("Kulüp adı", "name", 40)}
      <div className="grid grid-cols-2 gap-2">
        {text("Kısaltma (2–4)", "shortName", 4)}
        {text("Stadyum", "stadiumName", 40)}
        {color("Ana renk", "primaryColor")}
        {color("İkinci renk", "secondaryColor")}
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm">Güç</legend>
        {BOT_STRENGTHS.map((s) => {
          const t = target(s);
          return (
            <label
              key={s}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm",
                strength === s ? "border-home bg-surface-2" : "border-border",
              )}
            >
              <input
                type="radio"
                name="bot-strength"
                value={s}
                checked={strength === s}
                onChange={() => setStrength(s)}
              />
              <Bot className="size-4 shrink-0 text-muted" aria-hidden />
              <span className="flex-1">{BOT_STRENGTH_LABELS[s]}</span>
              {t !== null && (
                <span className="text-xs tabular-nums text-muted">ilk 11 ort. MY {t}</span>
              )}
            </label>
          );
        })}
      </fieldset>
      <p className="text-xs text-muted">
        Kadro normal oyuncu üreticisiyle kurulur; ilk 11 ortalaması seçilen güce yakın olur. Bot
        sonraki sezon lige ve kupaya katılır.
      </p>
    </ActionSheet>
  );
}
