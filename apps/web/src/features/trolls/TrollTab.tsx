import {
  DEFENSE_LABELS,
  FAKE_NEWS_TEMPLATES,
  TROLL_HOURS,
  TROLL_KINDS,
  TROLL_LABELS,
  trollPrice,
  trollProblem,
  type DefenseKind,
  type PlaceTrollBody,
  type Troll,
  type TrollKind,
  type TrollShop,
} from "@kagz/shared";
import { Shield, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import {
  useAdminRemoveTroll,
  useAdminTrolls,
  useBuyDefense,
  useClub,
  useClubs,
  useMe,
  usePlaceTroll,
  useTrollShop,
} from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

const jeton = (n: number) => `${n.toLocaleString("tr-TR")} jeton`;
const sectionTitle = "font-display text-lg font-bold";
const chip = (on: boolean) =>
  cn(
    "min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium",
    on ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted",
  );

/** Kara market › Trol: savunma, trol yap, yaptıkların ve sana yapılanlar. */
export function TrollTab() {
  const me = useMe();
  const shop = useTrollShop();
  const isAdmin = me.data?.user?.role === "admin";
  if (shop.isLoading) return <LoadingList rows={4} />;
  if (shop.error || !shop.data) return <ErrorBox error={shop.error} />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted">
        Troller yalnızca görünüştür; maça, kadroya, paraya etkisi yoktur. Bir kulüpte her türden
        aynı anda tek trol olur. Trol bitince yapanın adı açıklanır (anonim değilse).
      </p>
      <Defenses shop={shop.data} />
      <TrollForm shop={shop.data} ownClubId={me.data?.user?.clubId ?? null} />
      <TrollList
        title="Sana yapılanlar"
        trolls={shop.data.received}
        empty="Sana henüz trol yapılmadı."
      />
      <TrollList title="Yaptıkların" trolls={shop.data.sent} empty="Henüz trol yapmadın." />
      {isAdmin && <AdminTrolls />}
    </div>
  );
}

function Defenses({ shop }: { shop: TrollShop }) {
  const buy = useBuyDefense();
  const rows: { kind: DefenseKind; price: number; until: string | null; text: string }[] = [
    {
      kind: "shield",
      price: shop.rules.shieldPrice,
      until: shop.defenses.shieldUntil,
      text: `${shop.rules.shieldHours} saat sana hiç trol yapılamaz.`,
    },
    {
      kind: "mirror",
      price: shop.rules.mirrorPrice,
      until: shop.defenses.mirrorUntil,
      text: `${shop.rules.mirrorHours} saat içinde gelen ilk trol yapana döner, adı hemen açıklanır.`,
    },
  ];
  return (
    <section aria-labelledby="troll-defense" className="flex flex-col gap-2">
      <h2 id="troll-defense" className={sectionTitle}>
        Savunma
      </h2>
      <div className="grid gap-2 md:grid-cols-2">
        {rows.map((r) => (
          <div
            key={r.kind}
            className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3"
          >
            {r.kind === "shield" ? (
              <Shield className="size-6 shrink-0 text-primary" aria-hidden />
            ) : (
              <Sparkles className="size-6 shrink-0 text-primary" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{DEFENSE_LABELS[r.kind]}</p>
              <p className="text-xs text-muted">
                {r.until ? `Açık: ${formatKickoff(r.until)}'e kadar` : r.text}
              </p>
            </div>
            {!r.until && (
              <Button
                size="sm"
                disabled={buy.isPending || shop.balance < r.price}
                onClick={() => buy.mutate(r.kind)}
              >
                {jeton(r.price)}
              </Button>
            )}
          </div>
        ))}
      </div>
      {buy.error && (
        <p role="alert" className="text-sm text-danger">
          {buy.error.message}
        </p>
      )}
    </section>
  );
}

function TrollForm({ shop, ownClubId }: { shop: TrollShop; ownClubId: string | null }) {
  const clubs = useClubs();
  const place = usePlaceTroll();
  const [kind, setKind] = useState<TrollKind>("managerNickname");
  const [target, setTarget] = useState("");
  const [hours, setHours] = useState<24 | 48 | 72>(24);
  const [anonymous, setAnonymous] = useState(false);
  const [text, setText] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [extra, setExtra] = useState("");
  const targetClub = useClub(target || undefined);
  const others = (clubs.data ?? []).filter((c) => c.id !== ownClubId);
  const template = FAKE_NEWS_TEMPLATES.find((t) => t.id === templateId);
  const needsPlayer = kind === "playerNickname" || (kind === "fakeNews" && !!template?.needsPlayer);
  const needsText =
    kind === "managerNickname" || kind === "playerNickname" || kind === "stadiumName";

  const body: PlaceTrollBody = {
    kind,
    targetClubId: target,
    hours,
    anonymous,
    ...(needsText ? { text } : {}),
    ...(needsPlayer && playerId ? { playerId } : {}),
    ...(kind === "fakeNews" ? { templateId, ...(extra.trim() ? { extra } : {}) } : {}),
  };
  const price = trollPrice(kind, hours, anonymous, shop.rules);
  const problem = !target
    ? "Hedef kulüp seç"
    : (trollProblem(body, shop.rules) ?? (shop.balance < price ? "Jetonun yetmiyor" : null));

  const submit = () =>
    place.mutate(body, {
      onSuccess: () => {
        setText("");
        setExtra("");
      },
    });

  return (
    <section
      aria-labelledby="troll-form"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <h2 id="troll-form" className={sectionTitle}>
        Trol yap
      </h2>
      <div
        role="tablist"
        aria-label="Trol türü"
        className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1"
      >
        {TROLL_KINDS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            className={chip(kind === k)}
            onClick={() => {
              setKind(k);
              place.reset();
            }}
          >
            {TROLL_LABELS[k]}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Hedef kulüp
        <select className={fieldClass} value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Seç…</option>
          {others.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.ownerName ? ` (${c.ownerName})` : ""}
            </option>
          ))}
        </select>
      </label>
      {kind === "fakeNews" && (
        <label className="flex flex-col gap-1 text-sm">
          Haber kalıbı
          <select
            className={fieldClass}
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
          >
            <option value="">Seç…</option>
            {FAKE_NEWS_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsPlayer && (
        <label className="flex flex-col gap-1 text-sm">
          Oyuncu
          <select
            className={fieldClass}
            value={playerId}
            disabled={!target}
            onChange={(e) => setPlayerId(e.target.value)}
          >
            <option value="">Seç…</option>
            {(targetClub.data?.players ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsText && (
        <label className="flex flex-col gap-1 text-sm">
          {kind === "stadiumName" ? "Yeni stadyum adı" : "Lakap"}
          <Input
            value={text}
            maxLength={
              kind === "stadiumName"
                ? shop.rules.stadiumNameMaxLength
                : shop.rules.nicknameMaxLength
            }
            placeholder={kind === "stadiumName" ? "Kum Havuzu Arena" : "Tahta Bacak"}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      )}
      {kind === "fakeNews" && (
        <label className="flex flex-col gap-1 text-sm">
          Ek cümle (isteğe bağlı, en çok {shop.rules.extraMaxLength} karakter)
          <Input
            value={extra}
            maxLength={shop.rules.extraMaxLength}
            onChange={(e) => setExtra(e.target.value)}
          />
        </label>
      )}
      {kind === "fakeNews" ? (
        <p className="text-xs text-muted">
          Haber akışında gerçek gibi durur; {shop.rules.fakeNewsRevealHours} saat sonra “YALAN
          HABER” damgası yer.
        </p>
      ) : (
        <div role="group" aria-label="Süre" className="flex gap-2">
          {TROLL_HOURS.map((h) => (
            <button
              key={h}
              type="button"
              aria-pressed={hours === h}
              className={cn(chip(hours === h), "flex-1")}
              onClick={() => setHours(h)}
            >
              {h} saat
            </button>
          ))}
        </div>
      )}
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5"
          checked={anonymous}
          onChange={(e) => setAnonymous(e.target.checked)}
        />
        Anonim kal (fiyat ×{shop.rules.anonMultiplier}; bitince adın açıklanmaz)
      </label>
      {(place.error?.message ?? (target ? problem : null)) && (
        <p role="alert" className="text-sm text-danger">
          {place.error?.message ?? problem}
        </p>
      )}
      {place.data && (
        <p
          role="status"
          className={cn("text-sm", place.data.reflected ? "text-warning" : "text-success")}
        >
          {place.data.reflected
            ? "Ayna! Trol sana döndü ve adın açıklandı."
            : "Trol yapıldı. Bakalım kim olduğunu bulacaklar mı…"}
        </p>
      )}
      <Button disabled={!!problem || place.isPending} onClick={submit}>
        Trol yap · {jeton(price)}
      </Button>
    </section>
  );
}

const STATUS_LABEL: Record<Troll["status"], string> = {
  active: "Sürüyor",
  expired: "Bitti",
  removed: "Kaldırıldı",
};

function TrollRow({ troll, clubName }: { troll: Troll; clubName: string }) {
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={troll.status === "active" ? "warning" : "outline"}>
          {STATUS_LABEL[troll.status]}
        </Badge>
        <span className="font-medium">{TROLL_LABELS[troll.kind]}</span>
        {troll.reflected && <Badge variant="default">Aynadan döndü</Badge>}
        <span className="ml-auto text-xs text-muted">{formatKickoff(troll.endsAt)}</span>
      </div>
      <p>
        {clubName}
        {troll.text ? `: “${troll.text}”` : ""}
      </p>
      <p className="text-xs text-muted">
        {troll.mine
          ? `Sen yaptın${troll.anonymous ? " (anonim)" : ""}`
          : troll.author
            ? `Yapan: ${troll.author.displayName}`
            : troll.anonymous && troll.status !== "active"
              ? "Yapan: anonim"
              : "Yapan: ? (trol bitince açıklanır)"}
      </p>
    </li>
  );
}

function TrollList({ title, trolls, empty }: { title: string; trolls: Troll[]; empty: string }) {
  const clubs = useClubs();
  const name = (id: string) => clubs.data?.find((c) => c.id === id)?.name ?? "Kulüp";
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className={sectionTitle}>{title}</h2>
      {trolls.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {trolls.map((t) => (
            <TrollRow key={t.id} troll={t} clubName={name(t.targetClubId)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AdminTrolls() {
  const list = useAdminTrolls();
  const clubs = useClubs();
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const remove = useAdminRemoveTroll();
  const name = (id: string) => clubs.data?.find((c) => c.id === id)?.name ?? "Kulüp";
  return (
    <section aria-label="Etkin troller (admin)" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Etkin troller (admin)</h2>
      {(list.data ?? []).length === 0 ? (
        <p className="text-sm text-muted">Etkin trol yok.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.data!.map((t) => (
            <li
              key={t.id}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2 pl-3 text-sm"
            >
              <span className="min-w-0 flex-1">
                {TROLL_LABELS[t.kind]} → {name(t.targetClubId)}
                {t.text ? `: “${t.text}”` : ""}
                <span className="block text-xs text-muted">
                  Yapan: {t.author.displayName}
                  {t.anonymous ? " (anonim)" : ""}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Trolü kaldır"
                onClick={() => setRemoving(t.id)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <ActionSheet
          title="Trolü kaldır"
          submitLabel="Kaldır"
          submitting={remove.isPending}
          canSubmit={reason.trim().length >= 5}
          error={remove.error?.message ?? null}
          onClose={() => setRemoving(null)}
          onSubmit={() =>
            remove.mutate(
              { trollId: removing, reason: reason.trim() },
              {
                onSuccess: () => {
                  setRemoving(null);
                  setReason("");
                },
              },
            )
          }
        >
          <label className="flex flex-col gap-1 text-sm">
            Gerekçe (en az 5 karakter)
            <textarea
              className={fieldClass}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </ActionSheet>
      )}
    </section>
  );
}
