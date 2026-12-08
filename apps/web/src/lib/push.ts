import type { PushDeviceBody } from "@kagz/shared";

/**
 * Tarayıcının bildirim sistemi (Web Push; GAME_DESIGN › Teknik notlar › Telefon bildirimi). İzin
 * sorusu yalnızca kullanıcı düğmeye basınca (`enablePush`) çıkar.
 */

/** `ios-install`: iPhone / iPad'de site ana ekrana eklenmeden bildirim olmaz. */
export type PushSupport = "ok" | "unsupported" | "ios-install";

function isIos(): boolean {
  const ua = navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (isIos() && !isStandalone()) return "ios-install";
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
    ? "ok"
    : "unsupported";
}

/** Bildirim izni: `default` henüz sorulmadı, `denied` tarayıcıdan engellendi. */
export function pushPermission(): NotificationPermission {
  return "Notification" in window ? Notification.permission : "denied";
}

export class PushError extends Error {
  constructor(readonly reason: "denied" | "no-worker" | "failed") {
    super(reason);
  }
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new PushError("no-worker");
  return reg;
}

/** Bu cihazın kayıtlı adresi; kayıt yoksa null. */
export async function currentPushEndpoint(): Promise<string | null> {
  if (pushSupport() !== "ok") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub?.endpoint ?? null;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** İzni sorar ve cihazı tarayıcının bildirim servisine kaydeder; sunucuya gidecek kaydı döner. */
export async function enablePush(publicKey: string): Promise<PushDeviceBody> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new PushError("denied");
  const reg = await registration();
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new PushError("failed");
    return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
  } catch (err) {
    throw err instanceof PushError ? err : new PushError("failed");
  }
}

/** Bu cihazın kaydını tarayıcıda siler; silinen adresi döner (yoksa null). */
export async function disablePush(): Promise<string | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  await sub.unsubscribe();
  return sub.endpoint;
}
