import {
  DECOR_CUSTOM_BANNER_ID,
  DECOR_IMAGE_HEIGHT,
  DECOR_IMAGE_MAX_BYTES,
  DECOR_IMAGE_WIDTH,
  DECOR_KIND_LABELS,
  DECOR_KINDS,
  DECOR_PLACE_LABELS,
  DECOR_PLACES,
  STADIUM_DECOR,
  decorKindOf,
  decorPlaceLevel,
  decorProblem,
  openDecorPlaces,
  type DecorEntry,
  type DecorKind,
  type DecorPlace,
  type StadiumDecor,
  type StadiumDecorStatus,
} from "@kagz/shared";
import { Coins, ImageUp, Lock, ShoppingBag } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { HowItWorks } from "@/components/HowItWorks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatJeton } from "@/features/betting/BettingUi";
import { DecorSwatch } from "@/features/stadium-decor/DecorSwatch";
import { useMe, useSaveStadiumDecor, useStadiumDecor, useUploadDecorImage } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

/**
 * Stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri): Tesisler › Stadyum altında.
 * Haklar stadyum seviyesiyle bedava gelir; marketten görünüm alınır. Maç girdisi donarken süsler
 * maça kopyalanır.
 */
export function StadiumDecorPage() {
  const clubId = useMe().data?.user?.clubId ?? undefined;
  const status = useStadiumDecor(!!clubId);
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Stadyum süsleri</PageTitle>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : status.isLoading ? (
        <LoadingList rows={4} />
      ) : status.error || !status.data ? (
        <ErrorBox error={status.error} />
      ) : (
        // Kayıttan sonra taslak sunucudaki seçimle yeniden başlar.
        <DecorEditor key={JSON.stringify(status.data.decor)} status={status.data} />
      )}
      <Link
        to="/facilities"
        className="inline-flex min-h-11 items-center self-start text-sm text-home underline-offset-4 hover:underline"
      >
        Tesislere dön
      </Link>
    </div>
  );
}

type PlaceState = "open" | "closed" | "locked";

function DecorEditor({ status }: { status: StadiumDecorStatus }) {
  const [draft, setDraft] = useState<StadiumDecor>(status.decor);
  const save = useSaveStadiumDecor();
  const open = openDecorPlaces(status.rights);
  const owned = new Set(status.owned);
  const problem = decorProblem(draft, {
    open: [...open, ...status.closed],
    owned,
    rules: status.rules,
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(status.decor);
  const stateOf = (p: DecorPlace): PlaceState =>
    open.includes(p) ? "open" : status.closed.includes(p) ? "closed" : "locked";
  const set = (place: DecorPlace, entry: DecorEntry | null) => {
    save.reset();
    setDraft((d) => {
      const next = { ...d };
      if (entry) next[place] = entry;
      else delete next[place];
      return next;
    });
  };
  const { banners, boards, leds, shows } = status.rights;

  return (
    <>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3 text-sm">
        <span className="flex-1">
          Stadyum <strong>{status.level}. seviye</strong>: {banners} pankart, {boards} pano
          {leds > 0 && `, ${leds} LED`}
          {shows > 0 && `, ${shows} gösterişli süs`}
        </span>
        <span className="flex items-center gap-1 tabular-nums" aria-label="Jeton bakiyesi">
          <Coins className="size-4 text-warning" aria-hidden />
          {formatJeton(status.balance)}
        </span>
      </div>
      <HowItWorks>
        <p>
          Süsler 3D stadyumda görünür: canlı 3D maç, tam tekrar ve gol tekrarı. Oyuna hiçbir etkisi
          yoktur. Haklar stadyum seviyesiyle bedava gelir; marketten yalnızca görünüm alınır.
        </p>
        <p>
          İç sahada kendi kale arkanda ve yan tribünlerde süslersin. Deplasmanda yalnızca kale
          arkası pankartın ve satın aldıysan 1. gösterişli süsün rakibin stadyumuna gider.
        </p>
        <p>
          Seçimini istediğin zaman değiştirebilirsin; maçın girdisi donarken o anki süsler maça
          kopyalanır. Yazılarda küfür filtresi yok, admin uygunsuz yazı ve görseli siler.
        </p>
      </HowItWorks>
      <Link
        to="/market?tab=stadium"
        className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2"
      >
        <ShoppingBag className="size-5 shrink-0 text-muted" aria-hidden />
        <span className="flex-1">Kara markette yeni pankart, pano ve gösterişli süs al</span>
      </Link>

      {owned.has(DECOR_CUSTOM_BANNER_ID) && <CustomImage url={status.customBannerUrl} />}

      {DECOR_KINDS.map((kind) => (
        <section key={kind} aria-labelledby={`decor-${kind}`} className="flex flex-col gap-2">
          <h2 id={`decor-${kind}`} className="font-display text-lg font-semibold">
            {kind === "show" ? "Gösterişli süsler" : `${DECOR_KIND_LABELS[kind]}lar`}
          </h2>
          <ul className="flex flex-col gap-2">
            {DECOR_PLACES.filter((p) => decorKindOf(p) === kind).map((place) => (
              <PlaceRow
                key={place}
                place={place}
                kind={kind}
                state={stateOf(place)}
                lockLevel={decorPlaceLevel(status.rules.rightsTable, place)}
                entry={draft[place]}
                owned={owned}
                max={kind === "banner" ? status.rules.bannerMaxLength : status.rules.boardMaxLength}
                imageUrl={status.customBannerUrl}
                onChange={(e) => set(place, e)}
              />
            ))}
          </ul>
        </section>
      ))}

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 rounded-lg border border-border bg-background/95 p-3 shadow-sm backdrop-blur md:bottom-4">
        {(problem?.message ?? save.error?.message) && (
          <p role="alert" className="text-sm text-danger">
            {problem?.message ?? save.error?.message}
          </p>
        )}
        <Button
          className="h-11"
          disabled={!dirty || !!problem || save.isPending}
          onClick={() => save.mutate(draft)}
        >
          {save.isPending ? "Kaydediliyor…" : dirty ? "Süsleri kaydet" : "Kaydedildi"}
        </Button>
      </div>
    </>
  );
}

function PlaceRow({
  place,
  kind,
  state,
  lockLevel,
  entry,
  owned,
  max,
  imageUrl,
  onChange,
}: {
  place: DecorPlace;
  kind: DecorKind;
  state: PlaceState;
  lockLevel: number | null;
  entry: DecorEntry | undefined;
  owned: ReadonlySet<string>;
  max: number;
  imageUrl: string | null;
  onChange: (entry: DecorEntry | null) => void;
}) {
  const label = DECOR_PLACE_LABELS[place];
  const items = STADIUM_DECOR.filter((d) => d.kind === kind && (d.free || owned.has(d.id)));
  const withDefault = kind === "board" || kind === "led";
  const selectId = `decor-${place}-item`;
  const value = !entry ? "" : (entry.itemId ?? "default");

  if (state === "locked") {
    return (
      <li className="flex min-h-11 items-center gap-3 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted">
        <Lock className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">{label}</span>
        <span className="text-xs">
          {lockLevel ? `Stadyum ${lockLevel}. seviyede açılır` : "Açılmaz"}
        </span>
      </li>
    );
  }

  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-border bg-surface p-3",
        state === "closed" && "opacity-70",
      )}
    >
      <div className="flex items-center gap-2">
        <label htmlFor={selectId} className="flex-1 text-sm font-medium">
          {label}
        </label>
        {state === "closed" && <span className="text-xs text-warning">Kapalı</span>}
      </div>
      {state === "closed" && (
        <p className="text-xs text-muted">
          Stadyum seviyesi düştü: bu süs silinmedi ama maçlarda görünmez. Stadyum {lockLevel ?? "-"}
          . seviyeye yükselince yeniden açılır.
        </p>
      )}
      {entry && (
        <DecorSwatch kind={kind} itemId={entry.itemId} text={entry.text} imageUrl={imageUrl} />
      )}
      <select
        id={selectId}
        value={value}
        disabled={state === "closed"}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "") onChange(null);
          else
            onChange({
              itemId: v === "default" ? null : v,
              text: kind === "show" ? null : (entry?.text ?? null),
            });
        }}
        className="h-11 rounded-md border border-border bg-background px-3 text-sm"
      >
        <option value="">Boş</option>
        {withDefault && <option value="default">Varsayılan görünüm</option>}
        {items.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      {kind === "show" && items.length === 0 && (
        <p className="text-xs text-muted">Gösterişli süsü kara marketten al.</p>
      )}
      {entry && kind !== "show" && state === "open" && (
        <label className="flex flex-col gap-1 text-xs text-muted">
          Yazı (en çok {max} karakter)
          <Input
            className="h-11 text-sm text-foreground"
            value={entry.text ?? ""}
            maxLength={max}
            placeholder={kind === "banner" ? "Şampiyon geri döndü!" : "Bu akşam gol var"}
            onChange={(e) => onChange({ ...entry, text: e.target.value || null })}
          />
          <span className="self-end tabular-nums">
            {(entry.text ?? "").length} / {max}
          </span>
        </label>
      )}
      {state === "closed" && (
        <Button variant="outline" className="h-11" onClick={() => onChange(null)}>
          Kaldır
        </Button>
      )}
    </li>
  );
}

/** Dosyayı okuyup ölçüsünü denetler; sorun varsa Türkçe gerekçe. */
async function readImage(file: File): Promise<{ base64: string } | { problem: string }> {
  if (file.type !== "image/png" && file.type !== "image/jpeg") {
    return { problem: "Görsel PNG ya da JPEG olmalı." };
  }
  if (file.size > DECOR_IMAGE_MAX_BYTES) return { problem: "Görsel en fazla 300 KB olabilir." };
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth !== DECOR_IMAGE_WIDTH || img.naturalHeight !== DECOR_IMAGE_HEIGHT) {
      return { problem: `Görsel ${DECOR_IMAGE_WIDTH}×${DECOR_IMAGE_HEIGHT} piksel olmalı.` };
    }
  } catch {
    return { problem: "Görsel okunamadı." };
  } finally {
    URL.revokeObjectURL(url);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { base64: btoa(binary) };
}

function CustomImage({ url }: { url: string | null }) {
  const upload = useUploadDecorImage();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <section
      aria-labelledby="decor-image"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <h2 id="decor-image" className="text-sm font-medium">
        Özel pankart görselin
      </h2>
      {url ? (
        <img src={url} alt="Özel pankart" className="aspect-[4/1] w-full rounded-md object-cover" />
      ) : (
        <p className="text-xs text-muted">Henüz görsel yüklemedin.</p>
      )}
      <p className="text-xs text-muted">
        {DECOR_IMAGE_WIDTH}×{DECOR_IMAGE_HEIGHT} piksel, PNG ya da JPEG, en fazla 300 KB. Onaysız
        hemen görünür; uygunsuz görseli admin siler.
      </p>
      <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border px-4 text-sm font-medium hover:bg-surface-2">
        <ImageUp className="size-4" aria-hidden />
        {upload.isPending ? "Yükleniyor…" : url ? "Görseli değiştir" : "Görsel yükle"}
        <input
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          disabled={upload.isPending}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            upload.reset();
            const r = await readImage(file);
            if ("problem" in r) return setProblem(r.problem);
            setProblem(null);
            upload.mutate({ mime: file.type as "image/png" | "image/jpeg", base64: r.base64 });
          }}
        />
      </label>
      {(problem ?? upload.error?.message) && (
        <p role="alert" className="text-sm text-danger">
          {problem ?? upload.error?.message}
        </p>
      )}
    </section>
  );
}
