import { describe, expect, it } from "vitest";
import { memoryCategoryFor, memoryLimits, memoryTextKey } from "./memory";

describe("Studio memory helpers", () => {
  it("normalizes duplicate text without changing the stored wording", () => {
    expect(memoryTextKey("  Use   SHORT captions  ")).toBe("use short captions");
  });

  it("suggests deterministic categories for chat memories", () => {
    expect(memoryCategoryFor("Never add health claims")).toBe("boundary");
    expect(memoryCategoryFor("Our audience is Hong Kong office workers")).toBe("audience");
    expect(memoryCategoryFor("Keep a warm, short Cantonese tone")).toBe("voice");
    expect(memoryCategoryFor("Start every draft with a filming checklist")).toBe("workflow");
    expect(memoryCategoryFor("I usually post on Friday")).toBe("preference");
  });

  it("keeps the existing brand memory limits", () => {
    expect(memoryLimits()).toEqual({ max: 20, text: 240 });
  });
});
