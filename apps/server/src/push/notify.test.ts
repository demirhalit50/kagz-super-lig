import { DEFAULT_PUSH_PREFERENCES } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "../settings/defaults";
import { isQuietHour, planPushes, quietMinutes, type PushCandidate } from "./notify";
import { isPushEndpoint } from "./sender";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 7, 12, minute));
const candidate = (key: string, topic: PushCandidate["topic"], minute: number): PushCandidate => ({
  userId: "u",
  key,
  topic,
  title: key,
  body: "",
  path: "/",
  at: at(minute),
});

/** Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi). */
describe("telefon bildirimi kuralları", () => {
  it("gece sessiz saat: 00–08 arası; gece yarısını aşan aralık; eşitse yok", () => {
    const night = { start: 0, end: 8 };
    expect(isQuietHour(0, night)).toBe(true);
    expect(isQuietHour(7, night)).toBe(true);
    expect(isQuietHour(8, night)).toBe(false);
    expect(isQuietHour(23, night)).toBe(false);
    expect(isQuietHour(23, { start: 22, end: 6 })).toBe(true);
    expect(isQuietHour(5, { start: 22, end: 6 })).toBe(true);
    expect(isQuietHour(12, { start: 22, end: 6 })).toBe(false);
    expect(isQuietHour(3, { start: 4, end: 4 })).toBe(false);
    expect(quietMinutes(night)).toBe(480);
    expect(quietMinutes({ start: 22, end: 6 })).toBe(480);
    expect(quietMinutes({ start: 4, end: 4 })).toBe(0);
  });

  it("varsayılan sessiz saat 01–08: gece yarısından sonraki ilk saat açık (kış dalgası 00:50)", () => {
    const quiet = SETTINGS["push.quietHours"].default;
    expect(isQuietHour(0, quiet)).toBe(false);
    expect(isQuietHour(1, quiet)).toBe(true);
    expect(isQuietHour(7, quiet)).toBe(true);
    expect(isQuietHour(8, quiet)).toBe(false);
    expect(quietMinutes(quiet)).toBe(420);
  });

  it("saatlik sınır: maç önce, sonra eskiden yeniye; fazlası gitmez", () => {
    const plan = planPushes(
      [candidate("b", "trade", 2), candidate("a", "outbid", 1), candidate("m", "match", 5)],
      DEFAULT_PUSH_PREFERENCES,
      false,
      2,
    );
    expect(plan.map((p) => [p.candidate.key, p.send])).toEqual([
      ["m", true],
      ["a", true],
      ["b", false],
    ]);
    expect(
      planPushes([candidate("a", "outbid", 1)], DEFAULT_PUSH_PREFERENCES, false, 0)[0]!.send,
    ).toBe(false);
  });

  it("gece yalnızca maç; diğerleri plana girmez (sabaha kalır); kapalı tür gitmez ve sınırdan yemez", () => {
    const night = planPushes(
      [candidate("a", "announcement", 1), candidate("m", "match", 2), candidate("v", "voice", 3)],
      DEFAULT_PUSH_PREFERENCES,
      true,
      4,
    );
    expect(night.map((p) => [p.candidate.key, p.send])).toEqual([["m", true]]);
    const off = planPushes(
      [candidate("t", "troll", 1), candidate("f", "friendly", 2)],
      { ...DEFAULT_PUSH_PREFERENCES, troll: false },
      false,
      1,
    );
    expect(off.map((p) => [p.candidate.key, p.send])).toEqual([
      ["t", false],
      ["f", true],
    ]);
  });

  it("cihaz adresi yalnızca bilinen bildirim servislerinden", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/QGx")).toBe(true);
    expect(isPushEndpoint("https://db5p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isPushEndpoint("https://localhost/x")).toBe(false);
    expect(isPushEndpoint("https://evil.com/push.apple.com")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(isPushEndpoint("nonsense")).toBe(false);
  });
});
