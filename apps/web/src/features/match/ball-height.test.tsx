import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Ball } from "./Pitch";

afterEach(cleanup);

const draw = (height: number) =>
  render(
    <svg>
      <Ball x={500} y={300} height={height} />
    </svg>,
  ).container;

describe("2D sahada top yüksekliği", () => {
  it("yerdeki top: gölge yok, normal boy", () => {
    const c = draw(0);
    expect(c.querySelector("ellipse")).toBeNull();
    expect(c.querySelector("circle")).toHaveAttribute("r", "8");
    expect(c.querySelector("circle")).toHaveAttribute("cy", "300");
  });

  it("havadaki top büyür ve yukarı kalkar, gölgesi yerdeki noktada", () => {
    const c = draw(90);
    const shadow = c.querySelector("ellipse")!;
    expect(shadow).toHaveAttribute("cx", "500");
    expect(shadow).toHaveAttribute("cy", "300");
    const ball = c.querySelector("circle")!;
    expect(Number(ball.getAttribute("r"))).toBeCloseTo(16);
    expect(Number(ball.getAttribute("cy"))).toBeLessThan(300);
  });
});
