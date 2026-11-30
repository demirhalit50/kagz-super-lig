import { describe, expect, it } from "vitest";
import { ALL_ATTRIBUTES } from "./attributes";
import { TRAINING_FOCUS_ATTRIBUTES, TRAINING_FOCUSES, TRAINING_FOCUS_LABELS } from "./training";

describe("antrenman odağı", () => {
  it("odak grupları her özelliği tam bir kez kapsar; her odağın Türkçe adı var", () => {
    const all = TRAINING_FOCUSES.flatMap((f) => TRAINING_FOCUS_ATTRIBUTES[f]);
    expect([...all].sort()).toEqual([...ALL_ATTRIBUTES].sort());
    for (const f of TRAINING_FOCUSES) expect(TRAINING_FOCUS_LABELS[f]).toBeTruthy();
  });
});
