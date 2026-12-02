import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import type { AppConfig } from "../config";

/**
 * Ses sunucusu (LiveKit) arayüzü. Uçlar yalnızca bunu bilir; testler sahte bir sunucu verir.
 * LiveKit'in API anahtarı ve gizli anahtarı yalnızca burada kullanılır, istemciye gitmez.
 */
export interface VoiceBackend {
  /** İstemcinin bağlanacağı adres (wss://…). */
  readonly url: string;
  /** Kısa ömürlü oda token'ı (JWT). Konuşamayan katılımcı yayın yapamaz. */
  token(input: {
    roomId: string;
    identity: string;
    name: string;
    canSpeak: boolean;
    ttlSeconds: number;
  }): Promise<string>;
  /** Odadaki kişi sayısı (oda yoksa ya da sunucuya ulaşılamazsa 0). */
  participantCount(roomId: string): Promise<number>;
  /** Kişiyi odadan çıkarır (odada değilse bir şey yapmaz). */
  remove(roomId: string, identity: string): Promise<void>;
}

/** LiveKit'in yönetim API'si http(s) ister; istemci adresi ws(s) olabilir. */
const httpUrl = (url: string) => url.replace(/^ws(s?):\/\//, "http$1://");

/** Ortam değişkenlerinden LiveKit; üçü de tanımlı değilse null (ses odaları kapalı). */
export function liveKitFromConfig(
  config: Pick<AppConfig, "LIVEKIT_URL" | "LIVEKIT_API_KEY" | "LIVEKIT_API_SECRET">,
): VoiceBackend | null {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = config;
  if (!url || !key || !secret) return null;
  const rooms = new RoomServiceClient(httpUrl(url), key, secret, { requestTimeout: 3 });
  return {
    url,
    async token(input) {
      const at = new AccessToken(key, secret, {
        identity: input.identity,
        name: input.name,
        ttl: input.ttlSeconds,
      });
      at.addGrant({
        room: input.roomId,
        roomJoin: true,
        canSubscribe: true,
        canPublish: input.canSpeak,
        canPublishData: false,
      });
      return at.toJwt();
    },
    async participantCount(roomId) {
      try {
        return (await rooms.listParticipants(roomId)).length;
      } catch {
        return 0;
      }
    },
    async remove(roomId, identity) {
      try {
        await rooms.removeParticipant(roomId, identity);
      } catch {
        // Odada değilse ya da oda yoksa LiveKit hata döner: çıkarılacak kimse yok.
      }
    },
  };
}
