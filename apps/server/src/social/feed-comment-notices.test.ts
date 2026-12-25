import { describe, expect, it } from "vitest";
import { commentNotice, previewText, type MemberComment } from "./feed-comment-notices";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 12, minute));
const comment = (userId: string, minute: number, text = `${userId} metni`): MemberComment => ({
  userId,
  name: userId.toUpperCase(),
  text,
  createdAt: at(minute),
});
const opts = { userId: "me", since: at(0), ownClub: true, previewChars: 80 };

describe("yorum bildirimi metni", () => {
  it("tek kişi, toplanan kişiler (en son yazan önde, aynı kişi bir kez)", () => {
    expect(commentNotice([comment("a", 1)], opts)).toEqual({
      title: "Kulübünle ilgili paylaşıma A yazdı",
      body: "“a metni”",
    });
    const many = [comment("a", 1), comment("b", 2), comment("c", 3), comment("a", 4, "son")];
    expect(commentNotice(many, { ...opts, ownClub: false })).toEqual({
      title: "Yorum yazdığın paylaşıma A ve 2 kişi yazdı",
      body: "“son”",
    });
  });

  it("kendi yorumu ve daha önce görülenler sayılmaz; kimse yoksa null", () => {
    const list = [comment("a", 1), comment("me", 2), comment("b", 3)];
    expect(commentNotice(list, { ...opts, since: at(2) })?.title).toBe(
      "Kulübünle ilgili paylaşıma B yazdı",
    );
    expect(commentNotice([comment("me", 2)], opts)).toBeNull();
    expect(commentNotice(list, { ...opts, since: at(4) })).toBeNull();
  });

  it("uzun yorum kısalır, satırlar birleşir, emoji bölünmez", () => {
    expect(previewText("a\n\n b", 20)).toBe("a b");
    const cut = previewText("x".repeat(100), 20);
    expect([...cut]).toHaveLength(20);
    expect(cut.endsWith("…")).toBe(true);
    expect(previewText("🔥🔥🔥🔥", 3)).toBe("🔥🔥…");
  });
});
