import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { clubs, playersByClub } from "@/mocks/data";
import { photoIndex, PlayerPhoto } from "./PlayerPhoto";

it("grafik bağlamı olmadan 25 ayrı yüz gösterir", () => {
  const first = playersByClub.get(clubs[0]!.id)![0]!;
  const team = Array.from({ length: 25 }, (_, i) => ({ ...first, shirtNumber: i + 1 }));
  expect(new Set(team.map(photoIndex)).size).toBe(25);
  const view = render(<PlayerPhoto player={first} />);
  expect(view.container.querySelector("img")?.getAttribute("src")).toBeTruthy();
  view.unmount();
});
