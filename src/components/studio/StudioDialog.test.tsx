import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { StudioDialog } from "./StudioBrandSettings";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", t: (key: string) => key }) }));

describe("StudioDialog lifecycle", () => {
  const proto = HTMLDialogElement.prototype;
  const show = Object.getOwnPropertyDescriptor(proto, "showModal");
  const close = Object.getOwnPropertyDescriptor(proto, "close");

  beforeEach(() => {
    Object.defineProperty(proto, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  });
  afterEach(() => {
    cleanup();
    if (show) Object.defineProperty(proto, "showModal", show); else Reflect.deleteProperty(proto, "showModal");
    if (close) Object.defineProperty(proto, "close", close); else Reflect.deleteProperty(proto, "close");
  });

  it("opens natively and closes on unmount while the browser API is available", () => {
    const closeDialog = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
    Object.defineProperty(proto, "close", { configurable: true, value: closeDialog });
    const view = render(<StudioDialog title="活動角度" onClose={vi.fn()}><p>內容</p></StudioDialog>);
    expect(view.container.querySelector("dialog")?.open).toBe(true);
    view.unmount();
    expect(closeDialog).toHaveBeenCalledOnce();
  });

  it("finishes unmount safely when a test restores the dialog prototype before cleanup", () => {
    Reflect.deleteProperty(proto, "close");
    const view = render(<StudioDialog title="活動角度" onClose={vi.fn()}><p>內容</p></StudioDialog>);
    expect(view.container.querySelector("dialog")?.open).toBe(true);
    expect(() => view.unmount()).not.toThrow();
  });
});
