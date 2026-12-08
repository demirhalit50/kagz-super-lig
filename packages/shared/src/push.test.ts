import { describe, expect, it } from "vitest";
import { INBOX_TOPICS } from "./inbox";
import {
  DEFAULT_PUSH_PREFERENCES,
  PUSH_TOPIC_LABELS,
  PUSH_TOPIC_OF_INBOX,
  PUSH_TOPICS,
  PushPreferencesSchema,
  UpdatePushPreferencesBodySchema,
} from "./push";

describe("telefon bildirimi türleri", () => {
  it("her türün tercihi ve etiketi var; varsayılan hepsi açık", () => {
    expect(Object.keys(PushPreferencesSchema.shape).sort()).toEqual([...PUSH_TOPICS].sort());
    expect(Object.keys(PUSH_TOPIC_LABELS).sort()).toEqual([...PUSH_TOPICS].sort());
    expect(PushPreferencesSchema.parse(DEFAULT_PUSH_PREFERENCES)).toEqual(
      Object.fromEntries(PUSH_TOPICS.map((t) => [t, true])),
    );
  });

  it("mesaj kutusuna düşen her tür telefona da gider", () => {
    for (const topic of INBOX_TOPICS) expect(PUSH_TOPICS).toContain(PUSH_TOPIC_OF_INBOX[topic]);
    // Yalnızca telefona giden türler: maça kala, ses odası ve Salı Turnuvası kayıt hatırlatması.
    const fromInbox = new Set(Object.values(PUSH_TOPIC_OF_INBOX));
    expect(PUSH_TOPICS.filter((t) => !fromInbox.has(t))).toEqual(["match", "voice", "tournament"]);
  });

  it("tercih güncellemesinde yalnızca gönderilen türler; bilinmeyen tür reddedilir", () => {
    expect(UpdatePushPreferencesBodySchema.parse({ voice: false })).toEqual({ voice: false });
    expect(UpdatePushPreferencesBodySchema.safeParse({ sms: true }).success).toBe(false);
  });
});
