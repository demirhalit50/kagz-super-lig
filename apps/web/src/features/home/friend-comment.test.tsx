import type { FeedPost } from "@kagz/shared";
import { expect, it } from "vitest";
import { latestFriendComment } from "./FriendComment";

const comment = (id: string, createdAt: string, mine = false, type = "user") => ({
  id,
  postId: "p",
  author: { type, userId: id, displayName: id, clubId: null },
  text: id,
  createdAt,
  mine,
});

it("en yeni arkadaş yorumu seçilir; kendi yorumun ve bot hesaplar sayılmaz", () => {
  const posts = [
    { comments: [comment("eski", "2026-12-20T10:00:00Z")] },
    {
      comments: [
        comment("yeni", "2026-12-21T10:00:00Z"),
        comment("benim", "2026-12-22T10:00:00Z", true),
        comment("bot", "2026-12-23T10:00:00Z", false, "account"),
      ],
    },
  ] as unknown as FeedPost[];
  expect(latestFriendComment(posts)?.id).toBe("yeni");
  expect(latestFriendComment([])).toBeUndefined();
});
