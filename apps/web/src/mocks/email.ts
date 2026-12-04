import { DEFAULT_EMAIL_PREFERENCES, type EmailPreferences } from "@kagz/shared";

/**
 * Mock e-posta tercihleri (gerçekte sunucu; GAME_DESIGN › Teknik notlar › E-posta). Mock'ta e-posta
 * "açık" sayılır, hiçbir şey gönderilmez.
 */
const preferences = new Map<string, EmailPreferences>();

export function emailPreferencesOf(userId: string): EmailPreferences {
  return preferences.get(userId) ?? { ...DEFAULT_EMAIL_PREFERENCES };
}

export function setEmailPreferences(
  userId: string,
  patch: Partial<EmailPreferences>,
): EmailPreferences {
  const next = { ...emailPreferencesOf(userId), ...patch };
  preferences.set(userId, next);
  return next;
}

export function resetEmailPreferences() {
  preferences.clear();
}
