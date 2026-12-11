import {
  ADMIN_REASON_MIN,
  CLUB_SONG_KIND_LABELS,
  CLUB_SONG_KINDS,
  clubSongPresetTitle,
  type ClubSong,
  type ClubSongKind,
} from "@kagz/shared";
import { Music, Play, Square } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminRemoveClubSong, useClubSongs } from "@/hooks/queries";
import { clubSongSrc } from "@/lib/audio/club-songs";
import { useSongPreview } from "./preview";

/** Seçili parçanın adı ("Yüklenen dosya" ya da hazır parçanın adı); seçilmemişse null. */
export function clubSongTitle(song: ClubSong | null): string | null {
  if (!song) return null;
  return song.source === "upload" ? "Yüklenen dosya" : (clubSongPresetTitle(song.presetId) ?? "?");
}

/** Dinle / Durdur düğmesi (önizleme; aynı anda tek parça). */
export function ListenButton({ url, title }: { url: string; title: string }) {
  const preview = useSongPreview();
  const on = preview.playing === url;
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={on ? `Durdur: ${title}` : `Dinle: ${title}`}
      aria-pressed={on}
      onClick={() => preview.toggle(url)}
    >
      {on ? <Square /> : <Play />}
    </Button>
  );
}

/**
 * Kulüp sayfasında marş ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği):
 * her kulübün sayfasında dinlenir. Admin yüklenmiş uygunsuz dosyayı gerekçeyle kaldırır. Kulüp
 * hiçbirini seçmediyse görünmez.
 */
export function ClubSongsCard({ clubId, isAdmin }: { clubId: string; isAdmin: boolean }) {
  const songs = useClubSongs(clubId).data;
  if (!songs || (!songs.anthem && !songs.goal)) return null;
  return (
    <section
      aria-label="Marş ve gol müziği"
      className="mb-4 flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      {CLUB_SONG_KINDS.map((kind) => {
        const song = songs[kind];
        const url = clubSongSrc(kind, song);
        if (!song || !url) return null;
        const title = clubSongTitle(song)!;
        return (
          <div key={kind} className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <Music className="size-5 shrink-0 text-muted" aria-hidden />
              <p className="min-w-0 flex-1 truncate text-sm">
                <span className="text-muted">{CLUB_SONG_KIND_LABELS[kind]}: </span>
                <strong>{title}</strong>
              </p>
              <ListenButton url={url} title={`${CLUB_SONG_KIND_LABELS[kind]}, ${title}`} />
            </div>
            {isAdmin && song.source === "upload" && (
              <AdminClubSongRemove clubId={clubId} kind={kind} />
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Admin: yüklenen uygunsuz marşı ya da gol müziğini gerekçeyle kaldırır (işlem kaydına düşer). */
function AdminClubSongRemove({ clubId, kind }: { clubId: string; kind: ClubSongKind }) {
  const [reason, setReason] = useState("");
  const remove = useAdminRemoveClubSong();
  const ok = reason.trim().length >= ADMIN_REASON_MIN;
  const label = CLUB_SONG_KIND_LABELS[kind];
  const id = `song-remove-${kind}`;
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-border p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) remove.mutate({ clubId, kind, reason: reason.trim() });
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        Yüklenen {label.toLocaleLowerCase("tr")} dosyasını kaldır (admin)
      </label>
      <Input
        id={id}
        placeholder="Gerekçe"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {remove.error && (
        <p role="alert" className="text-sm text-danger">
          Dosya kaldırılamadı.
        </p>
      )}
      <Button type="submit" variant="outline" disabled={remove.isPending}>
        {label} dosyasını kaldır
      </Button>
      {!ok && reason.length > 0 && (
        <p className="text-xs text-muted">En az {ADMIN_REASON_MIN} karakter.</p>
      )}
    </form>
  );
}
