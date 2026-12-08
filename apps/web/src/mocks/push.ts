import { DEFAULT_PUSH_PREFERENCES, type PushPreferences, type PushSettings } from "@kagz/shared";

/**
 * Mock telefon bildirimi (gerçekte sunucu; GAME_DESIGN › Teknik notlar › Telefon bildirimi). Mock'ta
 * bildirim "açık" sayılır, hiçbir şey gönderilmez. Genel anahtar sahtedir: gerçek tarayıcı bununla
 * cihaz kaydedemez (kart hatayı gösterir).
 */
const MOCK_PUBLIC_KEY =
  "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
const preferences = new Map<string, PushPreferences>();
const devices = new Map<string, Set<string>>();

export function mockPushSettings(userId: string): PushSettings {
  return {
    enabled: true,
    publicKey: MOCK_PUBLIC_KEY,
    devices: devices.get(userId)?.size ?? 0,
    preferences: preferences.get(userId) ?? { ...DEFAULT_PUSH_PREFERENCES },
  };
}

export function setMockPushPreferences(userId: string, patch: Partial<PushPreferences>) {
  preferences.set(userId, { ...mockPushSettings(userId).preferences, ...patch });
  return mockPushSettings(userId);
}

export function addMockPushDevice(userId: string, endpoint: string) {
  devices.set(userId, new Set([...(devices.get(userId) ?? []), endpoint]));
  return mockPushSettings(userId);
}

export function removeMockPushDevice(userId: string, endpoint: string) {
  devices.get(userId)?.delete(endpoint);
  return mockPushSettings(userId);
}

export function resetMockPush() {
  preferences.clear();
  devices.clear();
}
