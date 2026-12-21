import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  ATTRIBUTE_LABELS,
  GOALKEEPING_ATTRIBUTES,
  MENTAL_ATTRIBUTES,
  PERSONALITIES,
  PERSONALITY_LABELS,
  PHYSICAL_ATTRIBUTES,
  POSITIONS,
  POSITION_LABELS,
  TECHNICAL_ATTRIBUTES,
  type AdminPlayerChanges,
  type AttributeKey,
  type Attributes,
  type Club,
  type PlayerPublic,
  wholeAttributes,
} from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClub, useClubs, useUpdatePlayer } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { AdjustBudgetSheet } from "./AdjustBudgetSheet";
import { EditClubSheet } from "./EditClubSheet";
import { ReleaseClubSheet } from "./ReleaseClubSheet";
import { adminErrorMessage } from "./admin-errors";
import { abilityTone } from "@/lib/rating";

/**
 * Süper admin düzeltme aracı (Halit isteği): hata durumunda oyuncunun açık verisi düzeltilir.
 * Gizli değerler (PO, GK, yaşlanma) burada yoktur. Her değişiklik önceki/sonraki değerle
 * herkese açık işlem kaydına düşer ve kayıt değiştirilemez.
 */
export function PlayersAdmin() {
  const clubs = useClubs();
  const [clubId, setClubId] = useState<string>("");
  const selected = clubId || clubs.data?.[0]?.id || "";
  const club = useClub(selected || undefined);
  const [editing, setEditing] = useState<PlayerPublic | null>(null);
  const [editingClub, setEditingClub] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const selectedClub = clubs.data?.find((c) => c.id === selected);
  const players = [...(club.data?.players ?? [])].sort(
    (a, b) => (a.shirtNumber ?? 100) - (b.shirtNumber ?? 100),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kulüp ve oyuncu düzeltme</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Yalnızca bir hata olduğunda kullan. Değişiklikler önceki ve sonraki değerleriyle tüm lig
          üyelerine görünür.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
            Kulüp
            <select
              className={fieldClass}
              value={selected}
              onChange={(e) => setClubId(e.target.value)}
            >
              {clubs.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline" disabled={!selectedClub} onClick={() => setEditingClub(true)}>
            Kulübü düzenle
          </Button>
          <Button variant="outline" disabled={!selectedClub} onClick={() => setAdjusting(true)}>
            Bütçe düzelt
          </Button>
          {selectedClub && !selectedClub.isBot && selectedClub.ownerName && (
            <Button variant="outline" onClick={() => setReleasing(true)}>
              Bota devret
            </Button>
          )}
        </div>
        {club.isLoading ? (
          <LoadingList rows={4} />
        ) : club.error ? (
          <ErrorBox error={club.error} />
        ) : (
          <ul className="flex flex-col text-sm">
            {players.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-2 border-b border-border/50 py-2 last:border-0"
              >
                <span className="w-7 shrink-0 text-right text-muted tabular-nums">
                  {p.shirtNumber ?? "–"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {p.firstName} {p.lastName}
                  </span>
                  <span className="text-xs text-muted">
                    {POSITION_LABELS[p.position]} · {p.age} yaş · MY{" "}
                    <span className={cn("font-semibold", abilityTone(p.currentAbility))}>
                      {p.currentAbility}
                    </span>
                  </span>
                </span>
                <Button
                  variant="outline"
                  aria-label={`${p.firstName} ${p.lastName} düzenle`}
                  onClick={() => setEditing(p)}
                >
                  Düzenle
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {editingClub && selectedClub && (
        <EditClubSheet club={selectedClub} onClose={() => setEditingClub(false)} />
      )}
      {adjusting && selectedClub && (
        <AdjustBudgetSheet club={selectedClub} onClose={() => setAdjusting(false)} />
      )}
      {releasing && selectedClub && (
        <ReleaseClubSheet club={selectedClub} onClose={() => setReleasing(false)} />
      )}
      {editing && (
        <EditPlayerSheet
          player={editing}
          clubs={clubs.data ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

const GROUPS: { title: string; keys: readonly AttributeKey[] }[] = [
  { title: "Teknik", keys: TECHNICAL_ATTRIBUTES },
  { title: "Zihinsel", keys: MENTAL_ATTRIBUTES },
  { title: "Fiziksel", keys: PHYSICAL_ATTRIBUTES },
  { title: "Kalecilik", keys: GOALKEEPING_ATTRIBUTES },
];

type Form = {
  firstName: string;
  lastName: string;
  age: string;
  position: PlayerPublic["position"];
  shirtNumber: string;
  clubId: string;
  personality: PlayerPublic["personality"];
  attrs: Record<string, string>;
};

const flat = (a: Attributes): Record<string, number> => Object.assign({}, ...Object.values(a));

function toForm(p: PlayerPublic): Form {
  return {
    firstName: p.firstName,
    lastName: p.lastName,
    age: String(p.age),
    position: p.position,
    shirtNumber: p.shirtNumber === null ? "" : String(p.shirtNumber),
    clubId: p.clubId ?? "",
    personality: p.personality,
    // Düzeltme tam puanla yapılır; ekrandaki ara puan (GAME_DESIGN › Ara puanlar) forma girmez.
    attrs: Object.fromEntries(
      Object.entries(flat(wholeAttributes(p.attributes))).map(([k, v]) => [k, String(v)]),
    ),
  };
}

const intIn = (s: string, min: number, max: number) => {
  const n = Number(s);
  return s.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/**
 * Formu oyuncuyla karşılaştırıp yalnızca değişen alanları döner. Geçersiz bir alan varsa
 * `null`. Özelliklerden biri değiştiyse tüm özellik nesnesi gönderilir (sunucu farkı kendisi çıkarır).
 */
export function diffPlayer(p: PlayerPublic, f: Form): AdminPlayerChanges | null {
  const age = intIn(f.age, 14, 45);
  const shirt = f.shirtNumber.trim() === "" ? null : intIn(f.shirtNumber, 1, 99);
  const first = f.firstName.trim();
  const last = f.lastName.trim();
  if (age === null || (f.shirtNumber.trim() !== "" && shirt === null) || !first || !last) {
    return null;
  }
  const attributes = Object.fromEntries(
    Object.entries(p.attributes).map(([group, values]) => [
      group,
      Object.fromEntries(Object.keys(values).map((k) => [k, intIn(f.attrs[k] ?? "", 1, 20)])),
    ]),
  ) as unknown as Attributes;
  const attrValues = Object.values(flat(attributes));
  if (attrValues.some((v) => v === null)) return null;

  const c: AdminPlayerChanges = {};
  if (first !== p.firstName) c.firstName = first;
  if (last !== p.lastName) c.lastName = last;
  if (age !== p.age) c.age = age;
  if (f.position !== p.position) c.position = f.position;
  if (shirt !== p.shirtNumber) c.shirtNumber = shirt;
  if ((f.clubId || null) !== p.clubId) c.clubId = f.clubId || null;
  if (f.personality !== p.personality) c.personality = f.personality;
  if (JSON.stringify(flat(attributes)) !== JSON.stringify(flat(wholeAttributes(p.attributes)))) {
    c.attributes = attributes;
  }
  return c;
}

function EditPlayerSheet({
  player,
  clubs,
  onClose,
}: {
  player: PlayerPublic;
  clubs: Club[];
  onClose: () => void;
}) {
  const update = useUpdatePlayer();
  const [form, setForm] = useState(() => toForm(player));
  const [reason, setReason] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const changes = diffPlayer(player, form);
  const changed = changes ? Object.keys(changes).length : 0;
  const canSubmit = changed > 0 && reason.trim().length >= ADMIN_REASON_MIN;

  const submit = () => {
    if (!changes || changed === 0) return;
    update.mutate({ playerId: player.id, changes, reason: reason.trim() }, { onSuccess: onClose });
  };

  const text = (label: string, k: "firstName" | "lastName") => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input className={fieldClass} value={form[k]} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  const num = (label: string, k: "age" | "shirtNumber", min: number, max: number) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        className={fieldClass}
        value={form[k]}
        onChange={(e) => set(k, e.target.value)}
      />
    </label>
  );

  return (
    <ActionSheet
      title="Oyuncuyu düzelt"
      submitLabel="Kaydet"
      submitting={update.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(update.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm font-semibold">
        {player.firstName} {player.lastName}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {text("Ad", "firstName")}
        {text("Soyad", "lastName")}
        {num("Yaş", "age", 14, 45)}
        {num("Forma no", "shirtNumber", 1, 99)}
        <label className="flex flex-col gap-1 text-sm">
          Mevki
          <select
            className={fieldClass}
            value={form.position}
            onChange={(e) => set("position", e.target.value as Form["position"])}
          >
            {POSITIONS.map((p) => (
              <option key={p} value={p}>
                {POSITION_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Karakter
          <select
            className={fieldClass}
            value={form.personality}
            onChange={(e) => set("personality", e.target.value as Form["personality"])}
          >
            {PERSONALITIES.map((p) => (
              <option key={p} value={p}>
                {PERSONALITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Kulüp
        <select
          className={fieldClass}
          value={form.clubId}
          onChange={(e) => set("clubId", e.target.value)}
        >
          {clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted">
        Özellikler tam puanla düzeltilir; değişen özelliğin ara puanı (ekrandaki 1–4 puan)
        sıfırlanır.
      </p>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="flex flex-col gap-1">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
            {g.title} (gerçek değer 1–20; oyuncular ×5, 100 üzerinden görür)
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {g.keys.map((k) => (
              <label key={k} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">{ATTRIBUTE_LABELS[k]}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={20}
                  className={cn(fieldClass, "w-16 shrink-0 text-center")}
                  value={form.attrs[k] ?? ""}
                  onChange={(e) => set("attrs", { ...form.attrs, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <p className="text-xs text-muted">
        MY ve potansiyel aralığı sunucuda yeniden hesaplanır. Gizli değerler buradan değişmez.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ör. yaş yanlış girilmiş"
        />
        <span className="text-xs text-muted">
          {changed > 0 ? `${changed} alan değişecek. ` : "Henüz değişiklik yok. "}
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}
