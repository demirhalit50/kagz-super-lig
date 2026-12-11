import {
  ApiRequestError,
  CLUB_SONG_KIND_LABELS,
  CLUB_SONG_KINDS,
  CLUB_SONG_MAX_BYTES,
  CLUB_SONG_MAX_SECONDS,
  CLUB_SONG_PRESETS,
  checkClubSongFile,
  clubSongProblemMessage,
  type ClubSongKind,
  type ClubSongs,
} from "@kagz/shared";
import { Check, ChevronLeft, FileAudio, Trash2, Upload } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ListenButton, clubSongTitle } from "@/features/club-songs/ClubSongsCard";
import { useClubSongs, useMe, useSetClubSong } from "@/hooks/queries";
import { clubSongSrc, presetSongUrl } from "@/lib/audio/club-songs";
import { bytesToBase64, readFileBytes } from "@/lib/png";
import { cn } from "@/lib/utils";
import { ErrorNote } from "./CrestPage";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

export function clubSongErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (err.code === "bad_club_song") return err.message;
    if (err.code === "no_club") return "Önce bir kulübün olmalı.";
  }
  return "Kaydedilemedi. Biraz sonra tekrar dene.";
}

function SongSection({ kind, songs }: { kind: ClubSongKind; songs: ClubSongs }) {
  const save = useSetClubSong();
  const [saved, setSaved] = useState<string | null>(null);
  const current = songs[kind];
  const currentUrl = clubSongSrc(kind, current);
  const label = CLUB_SONG_KIND_LABELS[kind];
  const onSaved = (text: string) => () => setSaved(text);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
        <FileAudio className="size-5 shrink-0 text-muted" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="text-muted">Şu anki {label.toLocaleLowerCase("tr")}: </span>
          <strong>{clubSongTitle(current) ?? "seçilmedi"}</strong>
        </p>
        {currentUrl && <ListenButton url={currentUrl} title={clubSongTitle(current)!} />}
        {current && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={`${label} kaldır`}
            disabled={save.isPending}
            onClick={() =>
              save.mutate(
                { kind, body: { source: "none" } },
                { onSuccess: onSaved(`${label} kaldırıldı.`) },
              )
            }
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {saved && (
        <p
          role="status"
          className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm"
        >
          {saved}
        </p>
      )}
      {save.error && <ErrorNote>{clubSongErrorMessage(save.error)}</ErrorNote>}

      <section aria-labelledby={`${kind}-presets`} className="flex flex-col gap-2">
        <h2 id={`${kind}-presets`} className="text-sm font-semibold">
          Hazır liste
        </h2>
        <ul aria-label={`Hazır ${label.toLocaleLowerCase("tr")} listesi`} className="grid gap-2">
          {CLUB_SONG_PRESETS[kind].map((p) => {
            const chosen = current?.source === "preset" && current.presetId === p.id;
            return (
              <li
                key={p.id}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-lg border bg-surface px-3 py-1.5",
                  chosen ? "border-home" : "border-border",
                )}
              >
                <ListenButton url={presetSongUrl(kind, p.id)} title={p.title} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.title}</span>
                {chosen ? (
                  <span className="inline-flex min-h-11 items-center gap-1 px-2 text-sm text-home">
                    <Check className="size-4" aria-hidden /> Seçili
                  </span>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={`Seç: ${p.title}`}
                    disabled={save.isPending}
                    onClick={() =>
                      save.mutate(
                        { kind, body: { source: "preset", presetId: p.id } },
                        { onSuccess: onSaved(`${label}: ${p.title}`) },
                      )
                    }
                  >
                    Seç
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <SongUpload kind={kind} onSaved={onSaved(`${label} yüklendi.`)} />
    </div>
  );
}

function SongUpload({ kind, onSaved }: { kind: ClubSongKind; onSaved: () => void }) {
  const [picked, setPicked] = useState<{ base64: string; seconds: number; kb: number } | null>(
    null,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const save = useSetClubSong();
  const label = CLUB_SONG_KIND_LABELS[kind];
  const inputId = `${kind}-file`;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPicked(null);
    setProblem(null);
    if (!file) return;
    const bytes = await readFileBytes(file);
    const checked = checkClubSongFile(kind, bytes);
    if ("problem" in checked) {
      setProblem(`${clubSongProblemMessage(kind, checked.problem)}.`);
      return;
    }
    setPicked({
      base64: bytesToBase64(bytes),
      seconds: Math.round(checked.seconds),
      kb: Math.ceil(bytes.length / 1024),
    });
  };

  const message = problem ?? (save.error ? clubSongErrorMessage(save.error) : null);
  return (
    <section aria-labelledby={`${kind}-upload`} className="flex flex-col gap-2">
      <h2 id={`${kind}-upload`} className="text-sm font-semibold">
        Kendi dosyan
      </h2>
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>
          MP3, en fazla {CLUB_SONG_MAX_SECONDS[kind]} saniye ve {CLUB_SONG_MAX_BYTES[kind] / 1024}{" "}
          KB
        </li>
        <li>Yalnızca kullanma hakkın olan bir müzik yükle.</li>
        <li>Yüklenen dosya hemen çalar; uygunsuz dosyayı admin kaldırabilir.</li>
      </ul>
      <label
        htmlFor={inputId}
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border p-3 text-sm"
      >
        <Upload className="size-5" aria-hidden /> MP3 dosyası seç
      </label>
      <input
        id={inputId}
        type="file"
        accept="audio/mpeg,.mp3"
        aria-label={`${label} için MP3 dosyası`}
        className="sr-only"
        onChange={(e) => void onFile(e)}
      />
      {message && <ErrorNote>{message}</ErrorNote>}
      {picked && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3">
          <ListenButton url={`data:audio/mpeg;base64,${picked.base64}`} title="Seçtiğin dosya" />
          <span className="min-w-0 flex-1 text-sm tabular-nums">
            {picked.seconds} sn · {picked.kb} KB
          </span>
          <Button
            type="button"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(
                { kind, body: { source: "upload", mp3Base64: picked.base64 } },
                {
                  onSuccess: () => {
                    setPicked(null);
                    onSaved();
                  },
                },
              )
            }
          >
            <Upload /> {save.isPending ? "Yükleniyor…" : "Yükle"}
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * Kulüp marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği): hazır
 * listeden seç ya da kendi MP3'ünü yükle; istediğin zaman değiştir.
 */
export function ClubSongsPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const songs = useClubSongs(clubId);
  const [kind, setKind] = useState<ClubSongKind>("anthem");

  const header = (
    <>
      <Link to="/club" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ChevronLeft className="size-4" aria-hidden /> Kulübüm
      </Link>
      <PageTitle>Marş ve gol müziği</PageTitle>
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
  if (songs.isLoading) return <LoadingList rows={3} />;
  if (songs.error) return <ErrorBox error={songs.error} />;
  if (!songs.data) return null;

  return (
    <div className="flex flex-col gap-4">
      {header}
      <p className="text-sm text-muted">
        Maç başında ev sahibinin marşı, golde golü atan takımın gol müziği, maç bitince kazananın
        marşı çalar (beraberlikte çalmaz). İstediğin zaman değiştirebilirsin. Maçta duymak için ses
        ve maç sesleri açık olmalı.
      </p>
      <div role="radiogroup" aria-label="Parça türü" className="grid grid-cols-2 gap-2">
        {CLUB_SONG_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "min-h-11 rounded-md border text-sm font-medium",
              kind === k ? "border-home bg-home/15 text-home" : "border-border",
            )}
          >
            {CLUB_SONG_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <SongSection key={kind} kind={kind} songs={songs.data} />
    </div>
  );
}
