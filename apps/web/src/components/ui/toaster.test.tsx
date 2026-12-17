import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resetToasts, toast } from "@/lib/toast";
import { Toaster } from "./toaster";

afterEach(() => {
  act(() => resetToasts());
  cleanup();
});

describe("bildirim şeridi", () => {
  it("başarı satırını ekran okuyucuya durum olarak, hatayı uyarı olarak verir", () => {
    render(<Toaster />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => {
      toast("Teklifin verildi");
      toast("Bütçe yetmiyor", "error");
    });
    expect(screen.getByRole("status")).toHaveTextContent("Teklifin verildi");
    expect(screen.getByRole("alert")).toHaveTextContent("Bütçe yetmiyor");
  });

  it("kapat düğmesi satırı kaldırır", () => {
    render(<Toaster />);
    act(() => void toast("Kaydedildi"));
    fireEvent.click(screen.getByRole("button", { name: "Bildirimi kapat" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
