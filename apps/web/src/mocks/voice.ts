import {
  LEAGUE_VOICE_ROOM_ID,
  matchVoiceRoomId,
  type Fixture,
  type User,
  type VoiceRoom,
  type VoiceToken,
} from "@kagz/shared";

/**
 * Mock sesli odalar (gerçekte sunucu + LiveKit, Faz 7 [B]). Ses yoktur: token adresi `mock://`
 * olduğunda istemci `FakeVoiceSession` kullanır ve odadaki SAHTE kişileri token'dan okur.
 * Gerçek token bir LiveKit JWT'sidir; istemci içini okumaz.
 */

export interface VoiceRules {
  openMinutes: number;
  closeMinutes: number;
  kickMinutes: number;
}

/** SAHTE lig üyeleri (mock'ta tek gerçek kullanıcı var). */
const FAKE_MEMBERS = [
  { identity: "user-2", name: "Hamıbıra" },
  { identity: "user-3", name: "Emre" },
  { identity: "user-4", name: "Kerem" },
] as const;

export interface MockVoiceParticipant {
  identity: string;
  name: string;
  canSpeak: boolean;
  /** Ekranını paylaşıyor mu (mock'ta lig odasında Emre paylaşır; izleme denensin diye). */
  sharing?: boolean;
}

/** Odadaki sahte kişiler (çıkarılanlar düşer). */
const present = new Map<string, MockVoiceParticipant[]>();
/** Oda → (kullanıcı → giriş yasağının bitişi, ms). */
const kicked = new Map<string, Map<string, number>>();

export function resetVoice() {
  present.clear();
  kicked.clear();
}

function participantsOf(roomId: string): MockVoiceParticipant[] {
  let list = present.get(roomId);
  if (!list) {
    list =
      roomId === LEAGUE_VOICE_ROOM_ID
        ? FAKE_MEMBERS.map((m) => ({ ...m, canSpeak: true, sharing: m.identity === "user-3" }))
        : FAKE_MEMBERS.slice(0, 2).map((m) => ({ ...m, canSpeak: true }));
    present.set(roomId, list);
  }
  return list;
}

const MIN = 60_000;

function matchRoom(f: Fixture, user: User, rules: VoiceRules, now: number): VoiceRoom | null {
  const start = Date.parse(f.scheduledAt);
  const opensAt = start - rules.openMinutes * MIN;
  // Mock'ta maçın bitiş anı bilinmiyor: canlı maçın odası açık, oynanmışlar kapalı sayılır.
  // Mock fikstürü geçmiş tarihli; başlama saatinden 3 saat geçmiş "scheduled" maç bayat sayılır.
  if (f.status === "played" || f.status === "postponed" || f.status === "cancelled") return null;
  if (f.status === "scheduled" && now > start + 180 * MIN) return null;
  if (opensAt - now > 24 * 60 * MIN) return null;
  const open = f.status === "live" || f.status === "locked" || now >= opensAt;
  const id = matchVoiceRoomId(f.id);
  return {
    id,
    kind: "match",
    fixtureId: f.id,
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    opensAt: new Date(opensAt).toISOString(),
    closesAt: null,
    open,
    // Maç odasında herkes konuşur (Halit kararı, 2026-12-03).
    canSpeak: true,
    participantCount: open ? participantsOf(id).length : 0,
  };
}

export function voiceRooms(
  fixtures: Fixture[],
  user: User,
  rules: VoiceRules,
  now = Date.now(),
): VoiceRoom[] {
  const league: VoiceRoom = {
    id: LEAGUE_VOICE_ROOM_ID,
    kind: "league",
    fixtureId: null,
    homeClubId: null,
    awayClubId: null,
    opensAt: null,
    closesAt: null,
    open: true,
    canSpeak: true,
    participantCount: participantsOf(LEAGUE_VOICE_ROOM_ID).length,
  };
  const matches = fixtures
    .map((f) => matchRoom(f, user, rules, now))
    .filter((r): r is VoiceRoom => r !== null)
    .sort((a, b) => Number(b.open) - Number(a.open) || a.opensAt!.localeCompare(b.opensAt!));
  return [league, ...matches];
}

type Fail = { ok: false; status: number; code: string; message: string };

export function joinVoice(
  fixtures: Fixture[],
  user: User,
  roomId: string,
  rules: VoiceRules,
  now = Date.now(),
): { ok: true; token: VoiceToken } | Fail {
  const room = voiceRooms(fixtures, user, rules, now).find((r) => r.id === roomId);
  if (!room) return { ok: false, status: 404, code: "not_found", message: "Oda bulunamadı" };
  if (!room.open) {
    return { ok: false, status: 409, code: "room_closed", message: "Oda henüz açılmadı" };
  }
  const until = kicked.get(roomId)?.get(user.id);
  if (until !== undefined && until > now) {
    return {
      ok: false,
      status: 403,
      code: "voice_kicked",
      message: "Admin seni bu odadan çıkardı; bir süre giremezsin",
    };
  }
  // SAHTE token: içinde odadaki sahte kişiler var (gerçekte LiveKit JWT'si).
  const token = JSON.stringify({ participants: participantsOf(roomId), self: user.displayName });
  return {
    ok: true,
    token: {
      roomId,
      url: "mock://voice",
      token,
      identity: user.id,
      canSpeak: room.canSpeak,
      expiresAt: new Date(now + 6 * 60 * MIN).toISOString(),
    },
  };
}

/** Kişinin odaya girişini `until` anına kadar yasaklar (çıkarma; testler de kullanır). */
export function banFromVoice(roomId: string, userId: string, until: number) {
  let m = kicked.get(roomId);
  if (!m) kicked.set(roomId, (m = new Map()));
  m.set(userId, until);
}

/** Admin paylaşımı durdurur: kişi odada kalır (gerçekte LiveKit izni yalnızca mikrofona iner). */
export function stopVoiceShare(
  fixtures: Fixture[],
  admin: User,
  roomId: string,
  userId: string,
  rules: VoiceRules,
  now = Date.now(),
): { ok: true; name: string } | Fail {
  const room = voiceRooms(fixtures, admin, rules, now).find((r) => r.id === roomId);
  const list = room?.open ? participantsOf(roomId) : [];
  const target = list.find((p) => p.identity === userId);
  if (!target) return { ok: false, status: 404, code: "not_found", message: "Bu kişi odada değil" };
  present.set(
    roomId,
    list.map((p) => (p.identity === userId ? { ...p, sharing: false } : p)),
  );
  return { ok: true, name: target.name };
}

export function kickFromVoice(
  fixtures: Fixture[],
  admin: User,
  roomId: string,
  userId: string,
  rules: VoiceRules,
  now = Date.now(),
): { ok: true; name: string } | Fail {
  const room = voiceRooms(fixtures, admin, rules, now).find((r) => r.id === roomId);
  const list = room?.open ? participantsOf(roomId) : [];
  const target = list.find((p) => p.identity === userId);
  if (!target) return { ok: false, status: 404, code: "not_found", message: "Bu kişi odada değil" };
  present.set(
    roomId,
    list.filter((p) => p.identity !== userId),
  );
  banFromVoice(roomId, userId, now + rules.kickMinutes * MIN);
  return { ok: true, name: target.name };
}
