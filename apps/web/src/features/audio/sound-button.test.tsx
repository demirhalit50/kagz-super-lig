import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetSoundEngine } from "@/lib/audio/engine";
import { SOUND_PREFS_KEY } from "@/lib/audio/prefs";
import { SoundButton } from "./SoundButton";

describe("hoparlör düğmesi", () => {
  beforeEach(() => {
    localStorage.clear();
    resetSoundEngine();
  });
  afterEach(cleanup);

  it("ses varsayılan kapalı; açılınca tercih bu cihazda saklanır", () => {
    render(<SoundButton />);
    fireEvent.click(screen.getByRole("button", { name: "Ses ayarları (ses kapalı)" }));
    const dialog = screen.getByRole("dialog", { name: "Ses" });
    expect(dialog).toBeInTheDocument();
    const master = screen.getByRole("switch", { name: "Ses" });
    expect(master).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: "Menü müziği" })).toBeDisabled();
    expect(screen.getByLabelText(/Ses seviyesi/)).toBeDisabled();

    const ui = screen.getByRole("switch", { name: "Arayüz sesleri" });
    expect(ui).toBeDisabled();
    expect(ui).toHaveAttribute("aria-checked", "false");
    fireEvent.click(master);
    fireEvent.click(ui);
    expect(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY)!)).toMatchObject({ ui: true });
    expect(master).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "Menü müziği" })).toBeEnabled();
    expect(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY)!)).toMatchObject({ enabled: true });

    fireEvent.change(screen.getByLabelText(/Ses seviyesi/), { target: { value: "40" } });
    expect(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY)!)).toMatchObject({ volume: 0.4 });

    fireEvent.click(screen.getByRole("switch", { name: "Maç sesleri" }));
    expect(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY)!)).toMatchObject({ match: false });

    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ses ayarları (ses açık)" })).toBeInTheDocument();
  });

  it("kayıtlı tercih okunur", () => {
    localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify({ enabled: true, volume: 0.3 }));
    resetSoundEngine();
    render(<SoundButton />);
    fireEvent.click(screen.getByRole("button", { name: "Ses ayarları (ses açık)" }));
    expect(screen.getByText("%30")).toBeInTheDocument();
  });
});
