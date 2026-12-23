import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CopyButton } from "./CopyButton";

function clipboard(writeText?: () => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: writeText ? { writeText } : undefined });
}
afterEach(() => { cleanup(); clipboard(); });

describe("CopyButton", () => {
  it("confirms once the text is copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    render(<CopyButton text="CODE-XYZ" label="複製兌換碼" />);
    fireEvent.click(screen.getByRole("button", { name: "複製兌換碼" }));
    expect(await screen.findByRole("button", { name: "已複製" })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("CODE-XYZ");
  });
  it.each([["is refused", () => Promise.reject(new Error("denied"))], ["is missing", undefined]])("says so when the clipboard %s", async (_name, write) => {
    clipboard(write);
    render(<CopyButton text="CODE-XYZ" label="複製兌換碼" />);
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("button", { name: "未能複製，請手動選取" })).toBeInTheDocument();
  });
});
