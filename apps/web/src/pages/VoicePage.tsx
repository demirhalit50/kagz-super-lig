import { ShieldCheck } from "lucide-react";
import { useVoice } from "@/features/voice/VoiceProvider";
import {
  ParticipantList,
  useClubMap,
  voiceRoomTitle,
  VoiceRoomCard,
} from "@/features/voice/VoiceUi";
import { useMe, useVoiceRooms } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/** Sesli odalar (GAME_DESIGN › Sesli lobiler): lig odası ve maç odaları. */
export function VoicePage() {
  const rooms = useVoiceRooms();
  const v = useVoice();
  const me = useMe();
  const clubs = useClubMap();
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
                <p className="text-sm text-muted">
                  Bu maç odasında iki menajer konuşur; sen dinleyicisin.
                </p>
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

      <p className="flex gap-2 text-xs text-muted">
        <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
        Odaya mikrofonun kapalı girersin. Konuşmalar kaydedilmez. Birini yalnızca kendin için
        sessize alabilirsin; admin bir kişiyi odadan çıkarırsa işlem kaydına düşer.
      </p>
    </div>
  );
}
