import { TacticSchema, type MatchEvent } from "@kagz/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { describeEvent } from "@/features/match/commentary";
import { lineupsAt } from "@/features/match/replay";
import { lineupNames, reportSubstitutions } from "@/features/match/report";
import { fixtures, matchDetail, playersByClub } from "@/mocks/data";
import { InstructionsEditor } from "./InstructionsEditor";
import {
  addSubstitution,
  autoFill,
  setSubstitutions,
  toTactic,
  validSubstitutions,
  type LineupDraft,
} from "./lineup-editor";

const players = playersByClub.get(fixtures[0]!.homeClubId)!;
const base = () => autoFill(players, "4-4-2");

describe("senaryo değişiklikleri (taslak)", () => {
  it("eklenen değişiklik kaydedilen taktikte; kadro değişince geçersiz olan atılır", () => {
    let d = addSubstitution(base(), "losing");
    d = addSubstitution(d, "losing");
    const list = d.rest.substitutions!.losing!;
    expect(list).toHaveLength(2);
    expect(new Set(list.map((x) => x.outPlayerId)).size).toBe(2);
    expect(list.every((x) => x.minute === 60)).toBe(true);
    const t = toTactic(d);
    expect("tactic" in t && t.tactic.substitutions?.losing).toHaveLength(2);
    expect("tactic" in t && TacticSchema.safeParse(t.tactic).success).toBe(true);

    // Giren yedek kadrodan çıkarılınca o değişiklik kaydedilmez.
    const gone = list[0]!.inPlayerId;
    const d2: LineupDraft = { ...d, bench: d.bench.filter((id) => id !== gone) };
    expect(validSubstitutions(d2).substitutions?.losing).toHaveLength(1);
    // Hepsi silinince alan hiç gönderilmez.
    expect(setSubstitutions(d, "losing", []).rest.substitutions).toBeUndefined();
  });
});

describe("taktik ekranında değişiklik düzenleme", () => {
  function Harness() {
    const [d, setD] = useState(base());
    return <InstructionsEditor draft={d} players={players} onChange={setD} />;
  }
  it("ekle, dakikayı değiştir, sil", () => {
    render(<Harness />);
    const add = screen.getAllByRole("button", { name: /Değişiklik ekle/ });
    fireEvent.click(add[0]!);
    const list = screen.getByRole("list", { name: "Geride kalırsak: oyuncu değişiklikleri" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    const minute = within(list).getByLabelText("1. değişiklik: en erken dakika");
    fireEvent.change(minute, { target: { value: "75" } });
    expect((minute as HTMLInputElement).value).toBe("75");
    fireEvent.click(within(list).getByRole("button", { name: "1. değişikliği sil" }));
    expect(within(list).queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("maç ekranında yedekler", () => {
  const played = fixtures.find((f) => f.status === "played")!;
  const detail = matchDetail(played);

  it("mock maçlar oyuncu değişikliğiyle oynar; yedek adları biliniyor", () => {
    expect(detail.lineups?.bench?.home.length).toBeGreaterThan(0);
    const subs = reportSubstitutions(detail);
    expect(subs.length).toBeGreaterThan(0);
    for (const s of subs) {
      expect(s.inName).not.toBe("?");
      expect(s.outName).not.toBe("?");
    }
  });

  it("değişiklikten sonra giren oyuncu çıkanın yuvasında", () => {
    const events = detail.events;
    const i = events.findIndex((e) => e.type === "substitution");
    const e = events[i]!;
    const before = lineupsAt(detail.lineups, events, i)!;
    const after = lineupsAt(detail.lineups, events, i + 1)!;
    const side = e.side!;
    const idx = before[side].findIndex((p) => p.playerId === e.targetPlayerId);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(after[side][idx]!.playerId).toBe(e.playerId);
    expect(after[side][idx]!.slot).toBe(before[side][idx]!.slot);
    const names = lineupNames(detail.lineups);
    const text = describeEvent(
      e,
      (id) => (id ? (names.get(id) ?? "?") : ""),
      (s: MatchEvent["side"]) => (s === "home" ? "Ev" : "Dep"),
    );
    expect(text).toMatch(/^Oyuncu değişikliği/);
    expect(text).toContain(names.get(e.playerId!)!);
  });
});
