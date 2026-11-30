import { ADMIN_REASON_MAX, ADMIN_REASON_MIN, type AdminClubChanges, type Club } from "@kagz/shared";
import { useState } from "react";
import { useUpdateClub } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

type Form = Pick<Club, "name" | "shortName" | "primaryColor" | "secondaryColor" | "stadiumName">;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Formu kulüple karşılaştırıp yalnızca değişen alanları döner; geçersiz bir alan varsa `null`.
 * Kısaltma büyük harfe çevrilir, renkler büyük harfli hex olarak gönderilir.
 */
export function diffClub(club: Club, f: Form): AdminClubChanges | null {
  const name = f.name.trim();
  const shortName = f.shortName.trim().toLocaleUpperCase("tr");
  const stadiumName = f.stadiumName.trim();
  const primaryColor = f.primaryColor.toUpperCase();
  const secondaryColor = f.secondaryColor.toUpperCase();
  if (!name || shortName.length < 2 || shortName.length > 4) return null;
  if (!HEX.test(primaryColor) || !HEX.test(secondaryColor)) return null;
  const c: AdminClubChanges = {};
  if (name !== club.name) c.name = name;
  if (shortName !== club.shortName) c.shortName = shortName;
  if (primaryColor !== club.primaryColor.toUpperCase()) c.primaryColor = primaryColor;
  if (secondaryColor !== club.secondaryColor.toUpperCase()) c.secondaryColor = secondaryColor;
  if (stadiumName !== club.stadiumName) c.stadiumName = stadiumName;
  return c;
}

/** Süper admin: kulübün görünen verisini düzelt (ad, kısaltma, renkler, stadyum). */
export function EditClubSheet({ club, onClose }: { club: Club; onClose: () => void }) {
  const update = useUpdateClub();
  const [form, setForm] = useState<Form>({
    name: club.name,
    shortName: club.shortName,
    primaryColor: club.primaryColor,
    secondaryColor: club.secondaryColor,
    stadiumName: club.stadiumName,
  });
  const [reason, setReason] = useState("");
  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const changes = diffClub(club, form);
  const changed = changes ? Object.keys(changes).length : 0;
  const canSubmit = changed > 0 && reason.trim().length >= ADMIN_REASON_MIN;

  const submit = () => {
    if (!changes || changed === 0) return;
    update.mutate({ clubId: club.id, changes, reason: reason.trim() }, { onSuccess: onClose });
  };

  const text = (label: string, k: "name" | "shortName" | "stadiumName", maxLength?: number) => (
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
      <span className="flex gap-2">
        <input
          type="color"
          aria-label={`${label} seçici`}
          className="h-11 w-11 shrink-0 cursor-pointer rounded-md border border-border bg-background"
          value={HEX.test(form[k]) ? form[k] : "#000000"}
          onChange={(e) => set(k, e.target.value)}
        />
        <input
          className={cn(fieldClass, "min-w-0 font-mono")}
          value={form[k]}
          maxLength={7}
          onChange={(e) => set(k, e.target.value)}
        />
      </span>
    </label>
  );

  return (
    <ActionSheet
      title="Kulübü düzelt"
      submitLabel="Kaydet"
      submitting={update.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(update.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm font-semibold">{club.name}</p>
      {text("Kulüp adı", "name")}
      <div className="grid grid-cols-2 gap-2">
        {text("Kısaltma (2–4)", "shortName", 4)}
        {text("Stadyum", "stadiumName")}
        {color("Ana renk", "primaryColor")}
        {color("İkinci renk", "secondaryColor")}
      </div>
      <p className="text-xs text-muted">Sahiplik ve bot durumu buradan değişmez.</p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ör. kulüp adında yazım hatası"
        />
        <span className="text-xs text-muted">
          {changed > 0 ? `${changed} alan değişecek. ` : "Henüz değişiklik yok. "}
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}
