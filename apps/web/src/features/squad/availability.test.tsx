import type { PlayerPublic } from "@kagz/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { autoFill } from "@/features/tactic/lineup-editor";
import { mockUser, playersByClub } from "@/mocks/data";
import { AvailabilityTags, isAvailable, unavailableText } from "./Availability";

const squad = () => playersByClub.get(mockUser.clubId!)!;

describe("sakatlık ve ceza", () => {
  it("oynayabilirlik ve açıklama", () => {
    expect(isAvailable({})).toBe(true);
    expect(isAvailable({ injuredMatches: 0, suspendedMatches: 0 })).toBe(true);
    expect(isAvailable({ injuredMatches: 2 })).toBe(false);
    expect(unavailableText({ injuredMatches: 2, suspendedMatches: 1 })).toBe(
      "sakat, 2 maç; cezalı, 1 maç",
    );
    expect(unavailableText({ yellowCards: 3 } as Partial<PlayerPublic>)).toBeNull();
  });

  it("etiketler: süreler yazıyla; dar satırda kısa", () => {
    const p = { injuredMatches: 2, suspendedMatches: 1, yellowCards: 3 };
    const { rerender } = render(<AvailabilityTags player={p} />);
    expect(screen.getByText("Sakat · 2 maç")).toBeInTheDocument();
    expect(screen.getByText("Cezalı · 1 maç")).toBeInTheDocument();
    expect(screen.getByLabelText("Bu sezon 3 sarı kart")).toBeInTheDocument();
    rerender(<AvailabilityTags player={p} compact />);
    expect(screen.getByLabelText("Sakat, 2 maç oynayamaz")).toHaveTextContent("Sakat");
    expect(screen.queryByLabelText("Bu sezon 3 sarı kart")).toBeNull();
  });

  it("mock kulübünde sakat oyuncu var; otomatik doldurma onu ilk 11'e koymaz", () => {
    const injured = squad().filter((p) => !isAvailable(p));
    expect(injured.length).toBeGreaterThan(0);
    const draft = autoFill(squad(), "4-4-2");
    for (const p of injured) expect(draft.slots).not.toContain(p.id);
    expect(draft.slots.filter(Boolean)).toHaveLength(11);
  });

  it("11 kişi çıkmıyorsa sakatlar da kullanılır", () => {
    const few = squad()
      .slice(0, 11)
      .map((p, i) => (i === 0 ? { ...p, injuredMatches: 1 } : p));
    expect(autoFill(few, "4-4-2").slots.filter(Boolean)).toHaveLength(11);
  });
});
