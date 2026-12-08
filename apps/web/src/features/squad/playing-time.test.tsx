import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clubs, mockUser, playersByClub } from "@/mocks/data";
import { PlayingTimeTag } from "./PlayingTime";

afterEach(cleanup);

describe("süre isteyen oyuncu", () => {
  it("etiket yalnızca süre isteyende görünür", () => {
    render(<PlayingTimeTag player={{ wantsPlayingTime: { since: "2026-01-01T00:00:00.000Z" } }} />);
    expect(screen.getByLabelText(/Süre istiyor/)).toHaveTextContent("Süre istiyor");
    cleanup();
    const { container } = render(<PlayingTimeTag player={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mock: menajerli kulüplerde süre isteyen var, bot kulüpte yok", () => {
    const wants = (id: string) =>
      (playersByClub.get(id) ?? []).filter((p) => p.wantsPlayingTime).length;
    expect(wants(mockUser.clubId!)).toBeGreaterThan(0);
    for (const c of clubs.filter((x) => x.isBot)) expect(wants(c.id)).toBe(0);
  });
});
