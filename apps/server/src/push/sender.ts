import type { PushPayload } from "@kagz/shared";
import webpush from "web-push";
import type { AppConfig } from "../config";

/** Kayıtlı bir cihaz (tarayıcının bildirim servisindeki adresi ve şifreleme anahtarları). */
export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** `gone`: cihaz artık yok (uygulama silinmiş, izin geri alınmış); kaydı silinir. */
export type PushResult = "ok" | "gone" | "error";

/**
 * Bildirim gönderici (GAME_DESIGN › Teknik notlar › Telefon bildirimi). Uçlar ve iş yalnızca bunu
 * bilir; testler sahte gönderici verir. Özel anahtar yalnızca burada kullanılır.
 */
export interface PushSender {
  /** Tarayıcının cihazı kaydederken kullandığı genel anahtar. */
  publicKey: string;
  send(device: PushDevice, payload: PushPayload): Promise<PushResult>;
}

type VapidConfig = Pick<AppConfig, "VAPID_PUBLIC_KEY" | "VAPID_PRIVATE_KEY" | "WEB_ORIGIN">;

/** Bildirim bu kadar saniye içinde cihaza ulaşamazsa bırakılır (maç bildirimi bayatlamasın). */
const TTL_SECONDS = 60 * 60;

/**
 * Gönderim adresinin bildirim servislerinden birine ait olması istenir: cihaz adresi kullanıcıdan
 * gelir, sunucu başka bir yere (ör. iç ağ) istek atmasın.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      url.port === "" &&
      PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** Ortam değişkenlerinden gönderici; anahtarlardan biri eksikse null (bildirim kapalı). */
export function pushSenderFromConfig(config: VapidConfig): PushSender | null {
  const publicKey = config.VAPID_PUBLIC_KEY;
  const privateKey = config.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  // Bildirim servisleri gönderenin iletişim adresini ister: sitenin adresi.
  const subject = config.WEB_ORIGIN.split(",")[0]!.trim().replace(/\/+$/, "");
  return {
    publicKey,
    async send(device, payload) {
      if (!isPushEndpoint(device.endpoint)) return "gone";
      try {
        await webpush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          JSON.stringify(payload),
          {
            vapidDetails: { subject, publicKey, privateKey },
            TTL: TTL_SECONDS,
            timeout: 10_000,
          },
        );
        return "ok";
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        return status === 404 || status === 410 ? "gone" : "error";
      }
    },
  };
}

/** Uygulamanın göndericisi: testlerin verdiği (null: kapalı) ya da ortam değişkenlerinden. */
export function appPushSender(deps: {
  push?: PushSender | null;
  config: VapidConfig;
}): PushSender | null {
  return deps.push !== undefined ? deps.push : pushSenderFromConfig(deps.config);
}
