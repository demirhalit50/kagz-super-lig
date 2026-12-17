import { PERSONALITY_DESCRIPTIONS, PlayerProfileSchema } from "@kagz/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockAttributeChanges, playerHistory, playersByClub } from "@/mocks/data";
import { MemoryRouter } from "react-router-dom";
import { AttributeGroups, PlayerSheet } from "./PlayerSheet";

afterEach(cleanup);

const squad = playersByClub.get("club-1")!;
const player = squad.find((p) => p.position !== "GK")!;

describe("gelişim okları", () => {
  it("artan yeşil yukarı, azalan kırmızı aşağı; değişmeyende ok yok; 100 üzerinden", () => {
    render(
      <AttributeGroups player={player} changes={{ weeks: 4, changes: { pace: 2, stamina: -1 } }} />,
    );
    expect(screen.getByLabelText("son 4 haftada +10")).toHaveClass("text-success");
    expect(screen.getByLabelText("son 4 haftada −5")).toHaveClass("text-danger");
    expect(screen.queryAllByLabelText(/son 4 haftada/)).toHaveLength(2);
  });

  it("ok verilmezse eskisi gibi (kadro ekranı)", () => {
    render(<AttributeGroups player={player} />);
    expect(screen.queryAllByLabelText(/haftada/)).toHaveLength(0);
  });

  it("mock profil şemadan geçer: genç artar, 30+ düşer", () => {
    for (const p of squad) {
      const profile = {
        player: p,
        history: playerHistory(p),
        attributeChanges: mockAttributeChanges(p),
      };
      expect(PlayerProfileSchema.safeParse(profile).success).toBe(true);
      const deltas = Object.values(profile.attributeChanges.changes);
      if (p.age <= 24) expect(deltas.every((d) => d > 0)).toBe(true);
      if (p.age >= 30) expect(deltas.every((d) => d < 0)).toBe(true);
    }
  });
});

describe("oyuncu kartı", () => {
  it("kişiliğin maçtaki etkisini yazar", () => {
    const lazy = { ...player, personality: "lazy" as const };
    render(
      <MemoryRouter>
        <PlayerSheet player={lazy} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(`Tembel: ${PERSONALITY_DESCRIPTIONS.lazy}`, { exact: false }),
    ).toBeInTheDocument();
    expect(PERSONALITY_DESCRIPTIONS.lazy).toMatch(/çalışkanlığı 3 puan düşük/);
  });
});
