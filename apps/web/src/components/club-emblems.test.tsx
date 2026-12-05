import { defaultClubKits } from "@kagz/shared";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClubEmblems } from "./ClubEmblems";

vi.mock("@/lib/features", async (orig) => ({
  ...(await orig<typeof import("@/lib/features")>()),
  isFeatureReady: () => true,
}));

const club = {
  id: "c1",
  shortName: "BOM",
  primaryColor: "#1e3a8a",
  secondaryColor: "#facc15",
  crest: undefined,
  kitPattern: "plain" as const,
};

describe("kulüp kimliği", () => {
  it("arma, forma ve maskot yan yana; maskot yoksa yalnızca arma ve forma", () => {
    const { unmount } = render(
      <ClubEmblems
        club={{ ...club, mascot: { kind: "template", animal: "eagle", name: "Kartal" } }}
      />,
    );
    expect(screen.getByText("BOM")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Forma" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Maskot: Kartal" })).toBeInTheDocument();
    unmount();
    render(<ClubEmblems club={club} />);
    expect(screen.queryByRole("img", { name: /Maskot/ })).not.toBeInTheDocument();
  });

  it("forma iç saha formasıdır: yüklenen görseli varsa o görünür", () => {
    const kits = defaultClubKits(club);
    const { container } = render(
      <ClubEmblems
        club={{
          ...club,
          kits: { ...kits, home: { ...kits.home, imageUrl: "/api/k/home.png?v=2" } },
        }}
      />,
    );
    expect(within(container).getByRole("img", { name: "Forma" })).toHaveAttribute(
      "src",
      "/api/k/home.png?v=2",
    );
  });
});
