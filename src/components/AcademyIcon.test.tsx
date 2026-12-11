import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { BookOpen, Plane, Star } from "lucide-react";
import { AcademyIcon, academyIconFor } from "./AcademyIcon";

describe("AcademyIcon", () => {
  it("maps seeded emoji to lucide icons, ignoring variation selectors", () => {
    expect(academyIconFor("⭐")).toBe(Star);
    expect(academyIconFor("✈️")).toBe(Plane);
    expect(academyIconFor("✈")).toBe(Plane);
  });

  it("falls back to a book icon for unknown or empty values", () => {
    expect(academyIconFor("🦄")).toBe(BookOpen);
    expect(academyIconFor(null)).toBe(BookOpen);
  });

  it("renders a decorative svg instead of the emoji text", () => {
    const { container } = render(<AcademyIcon emoji="⭐" />);
    expect(container.textContent).toBe("");
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
