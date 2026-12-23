import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Phrases } from "./SitePieces";

describe("Phrases", () => {
  afterEach(() => cleanup());

  it.each([
    ["由加入到收到獎勵，五個步驟", ["由加入到收到獎勵，", "五個步驟"]],
    ["公平、清楚、由你作主", ["公平、", "清楚、", "由你作主"]],
  ])("keeps each Chinese clause whole: %s", (text, clauses) => {
    const { container } = render(<h2><Phrases>{text}</Phrases></h2>);
    expect([...container.querySelectorAll(".ac-phrase")].map(n => n.textContent)).toEqual(clauses);
    expect(container.textContent).toBe(text);
  });

  it.each(["Five steps, each with a person accountable", "告訴我們你的目標", "，"])("leaves other text as it is: %s", (text) => {
    const { container } = render(<h2><Phrases>{text}</Phrases></h2>);
    expect(container.querySelector(".ac-phrase")).toBeNull();
    expect(container.textContent).toBe(text);
  });
});
