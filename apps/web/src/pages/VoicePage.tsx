import { ShieldCheck } from "lucide-react";
import { useVoice } from "@/features/voice/VoiceProvider";
import {
  ParticipantList,
  useClubMap,
  voiceRoomTitle,
  VoiceRoomCard,
} from "@/features/voice/VoiceUi";
import { useManagerActivity, useMe, useVoiceRooms } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

function lastSeen(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 2) return "Çevrimiçi";
  if (minutes < 60) return minutes + " dk önce";
  if (minutes < 1440) return Math.floor(minutes / 60) + " saat önce";
  return Math.floor(minutes / 1440) + " gün önce";
}

/** Sesli odalar (GAME_DESIGN › Sesli lobiler): lig odası ve maç odaları. */
export function VoicePage() {
  const rooms = useVoiceRooms();
  const v = useVoice();
  const me = useMe();
  const clubs = useClubMap();
  const canView = !!me.data?.user && me.data.user.role !== "guest";
  const activity = useManagerActivity(canView);
  const managers =
    canView && activity.isSuccess
      ? activity.data
          .flatMap(({ clubId, minutesAgo }) => {
            const club = clubs.get(clubId);
            return club?.ownerName && !club.isBot ? [{ club, minutesAgo }] : [];
          })
          .sort(
            (a, b) =>
              (a.minutesAgo ?? Infinity) - (b.minutesAgo ?? Infinity) ||
              a.club.name.localeCompare(b.club.name, "tr"),
          )
      : [];
  const isAdmin = me.data?.user?.role === "admin";

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Sesli odalar</PageTitle>
      {v.error && (
        <p role="alert" className="rounded-lg border border-danger/40 p-3 text-sm text-danger">
          {v.error}
        </p>
      )}

      {v.status !== "idle" && v.room && (
        <section className="flex flex-col gap-2" aria-labelledby="voice-current">
          <h2 id="voice-current" className="font-display text-lg font-bold">
            {voiceRoomTitle(v.room, clubs)}
          </h2>
          {v.status === "connecting" ? (
            <LoadingList rows={3} />
          ) : (
            <>
              {!v.canSpeak && (
                <p className="text-sm text-muted">Bu odada dinleyicisin; mikrofonun kapalı.</p>
              )}
              <ParticipantList isAdmin={isAdmin} />
            </>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2" aria-labelledby="voice-rooms">
        <h2 id="voice-rooms" className="font-display text-lg font-bold">
          Odalar
        </h2>
        {rooms.isLoading ? (
          <LoadingList rows={3} />
        ) : rooms.error || !rooms.data ? (
          <ErrorBox error={rooms.error} />
        ) : (
          <ul className="flex flex-col gap-2">
            {rooms.data.map((r) => (
              <VoiceRoomCard key={r.id} room={r} />
            ))}
          </ul>
        )}
      </section>

      {managers.length > 0 && (
        <section aria-labelledby="voice-managers" className="border-t border-border pt-3">
          <h2 id="voice-managers" className="mb-1 text-xs font-medium text-muted">
            Menajerler · Son görülme
          </h2>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {managers.map(({ club, minutesAgo }) => (
              <li key={club.id} className="flex min-w-0 items-center gap-2 py-1 text-xs">
                <span className="shrink-0 text-[11px] text-muted">{club.shortName}</span>
                <span className="truncate">{club.ownerName}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted tabular-nums">
                  {lastSeen(minutesAgo)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="flex gap-2 text-xs text-muted">
        <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
        Odaya mikrofonun kapalı girersin. Konuşmalar kaydedilmez. Birini yalnızca kendin için
        sessize alabilirsin; admin bir kişiyi odadan çıkarırsa işlem kaydına düşer.
      </p>
    </div>
  );
}
