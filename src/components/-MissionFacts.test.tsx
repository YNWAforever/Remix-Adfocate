import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MissionFacts } from "./MissionFacts";
import type { Mission } from "@/lib/queries/kocmax";

const base: Mission = {
  id: "m1", slug: "m1", title: "T", mission_type: "ugc", points_reward: 300,
  quota: 10, filled: 7, status: "active", required_level: "L0",
};

describe("MissionFacts", () => {
  it("shows reward, spots left, unknown deadline, and explicit L0 eligibility", () => {
    render(<MissionFacts mission={base} creatorLevel="L0" />);
    expect(screen.getByText(/300 積分/)).toBeInTheDocument();
    expect(screen.getByText("尚餘 3 個")).toBeInTheDocument();
    expect(screen.getByText("未提供")).toBeInTheDocument();
    expect(screen.getByText("所有等級可參加")).toBeInTheDocument();
  });

  it("appends cash when present and shows 額滿 when full", () => {
    render(<MissionFacts mission={{ ...base, cash_reward: 500, filled: 10 }} creatorLevel="L0" />);
    expect(screen.getByText(/HK\$500/)).toBeInTheDocument();
    expect(screen.getByText("額滿")).toBeInTheDocument();
  });

  it("shows a locked eligibility label when under-levelled", () => {
    render(<MissionFacts mission={{ ...base, required_level: "L2" }} creatorLevel="L1" />);
    expect(screen.getByText("需 L2 · 你是 L1")).toBeInTheDocument();
  });

  it("formats cash and deadline for the creator locale", () => {
    render(<MissionFacts mission={{ ...base, cash_reward: 500, deadline: "2026-06-30T00:00:00Z" }} creatorLevel="L0" />);
    expect(screen.getByText(/300 積分.*HK\$500\.00/)).toBeInTheDocument();
    expect(screen.getByText(/2026.*6.*30/)).toBeInTheDocument();
  });

  it("puts the points and an unstated cash reward on separate lines", () => {
    render(<MissionFacts mission={base} creatorLevel="L0" />);
    expect(screen.getByText("300 積分")).toHaveClass("block");
    expect(screen.getByText("現金獎勵: 未提供")).toHaveClass("block");
  });

  it("does not promise unlimited time when the API date is invalid", () => {
    render(<MissionFacts mission={{ ...base, deadline: "not-a-date" }} creatorLevel="L0" />);
    expect(screen.getByText("未提供")).toBeInTheDocument();
  });
});
