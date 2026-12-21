import { createContext } from "react";
import { atmosphereOverride, CLEAR, type Atmosphere } from "./atmosphere";

/** Maçların yaklaşık beşte biri yağmurlu (Burak, 2026-12-21). */
export const RAIN_CHANCE = 0.2;
/** Bu saatten (lig saati, İstanbul) sonra başlayan maçlar gece maçı. */
export const NIGHT_FROM_HOUR = 18;

const hourFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  hourCycle: "h23",
  timeZone: "Europe/Istanbul",
});

/** Maç kimliğinden 0–1 arası sabit sayı: aynı maç canlıda da tekrarda da aynı havayı alır. */
export function weatherRoll(fixtureId: string): number {
  let h = 2166136261;
  for (let i = 0; i < fixtureId.length; i++) {
    h ^= fixtureId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Son karıştırma: ardışık kimlikler (fx-1, fx-2 …) de dağılsın.
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Görsel hava: oyun sonucunu etkilemez, yalnızca 3D sahnenin ışığı ve yağmuru. */
export function matchAtmosphere(fixtureId?: string, scheduledAt?: string): Atmosphere {
  if (!fixtureId) return CLEAR;
  const hour = scheduledAt ? Number(hourFormat.format(new Date(scheduledAt))) : 12;
  return {
    night: hour >= NIGHT_FROM_HOUR || hour < 6,
    rain: weatherRoll(fixtureId) < RAIN_CHANCE,
  };
}

/** Adresteki `?hava=` denemesi önce gelir, sonra maçın kuralı. */
export function resolveAtmosphere(fixtureId?: string, scheduledAt?: string): Atmosphere {
  return atmosphereOverride() ?? matchAtmosphere(fixtureId, scheduledAt);
}

/** Maç sayfası ve 3D tekrar sayfası verir; canlı 3D saha ve tekrarlar okur. */
export const MatchAtmosphereContext = createContext<Atmosphere>(CLEAR);
