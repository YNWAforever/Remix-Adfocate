import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createReviewMemoryClient } from "@/studio-review/memory";
import type { MemoryHubClient } from "@/lib/studio/memory";
import { MemoryHub } from "./MemoryHub";
import { useMemoryHub } from "./useMemoryHub";

vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ lang: "zh", t: (key: string) => key }) }));

function mockStudioDialog() {
  const prototype = HTMLDialogElement.prototype;
  const show = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(prototype, "close");
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  return () => {
    if (show) Object.defineProperty(prototype, "showModal", show);
    else Reflect.deleteProperty(prototype, "showModal");
    if (close) Object.defineProperty(prototype, "close", close);
    else Reflect.deleteProperty(prototype, "close");
  };
}

function Harness({ client, onClose, failToggle = false }: {
  client: MemoryHubClient;
  onClose?: () => void;
  failToggle?: boolean;
}) {
  const hub = useMemoryHub(client, null);
  const [enabled, setEnabled] = useState(true);
  return <MemoryHub brandName="Island Coffee" enabled={enabled} hub={hub}
    onToggleEnabled={async next => {
      if (failToggle) throw new Error("offline");
      setEnabled(next);
    }}
    onClose={onClose ?? vi.fn()}/>;
}

let restoreDialog: () => void;
beforeEach(() => { restoreDialog = mockStudioDialog(); });
afterEach(() => { cleanup(); restoreDialog(); vi.restoreAllMocks(); });

describe("MemoryHub", () => {
  it("shows seeded memories with provenance and pauses or resumes in place", async () => {
    const client = createReviewMemoryClient();
    render(<Harness client={client}/>);
    await screen.findByText("Use short, warm Cantonese sentences in captions.");
    expect(screen.getByText("3 則使用中 · 1 則已暫停")).toBeVisible();
    expect(screen.getAllByText(/對話建議/)).toHaveLength(2);
    expect(screen.getByText(/由舊設定匯入/)).toBeVisible();
    const card = () => screen.getByText("Use short, warm Cantonese sentences in captions.").closest("article")!;
    fireEvent.click(within(card()).getByRole("button", { name: "暫停" }));
    await waitFor(() => expect(screen.getByText("2 則使用中 · 2 則已暫停")).toBeVisible());
    expect(within(card()).getByRole("button", { name: "恢復" })).toBeVisible();
    fireEvent.click(within(card()).getByRole("button", { name: "恢復" }));
    await waitFor(() => expect(screen.getByText("3 則使用中 · 1 則已暫停")).toBeVisible());
    expect(within(card()).getByRole("button", { name: "暫停" })).toBeVisible();
  });

  it("edits, adds, rejects a duplicate and removes after confirmation", async () => {
    const client = createReviewMemoryClient();
    render(<Harness client={client}/>);
    const voice = await screen.findByText("Use short, warm Cantonese sentences in captions.");
    fireEvent.click(within(voice.closest("article")!).getByRole("button", { name: "編輯" }));
    const field = screen.getByRole("textbox", { name: "記憶內容" });
    expect(field).toHaveValue("Use short, warm Cantonese sentences in captions.");
    fireEvent.change(field, { target: { value: "Use short, friendly Cantonese captions." } });
    fireEvent.click(screen.getByRole("button", { name: "儲存記憶" }));
    await screen.findByText("Use short, friendly Cantonese captions.");
    expect(screen.queryByText("Use short, warm Cantonese sentences in captions.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "新增記憶" }));
    fireEvent.change(screen.getByRole("textbox", { name: "記憶內容" }), { target: { value: "Ask a question at the end." } });
    fireEvent.change(screen.getByRole("combobox", { name: "分類" }), { target: { value: "workflow" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存記憶" }));
    await screen.findByText("Ask a question at the end.");
    expect(screen.getByText("4 則使用中 · 1 則已暫停")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "新增記憶" }));
    fireEvent.change(screen.getByRole("textbox", { name: "記憶內容" }), { target: { value: "Ask a question at the end." } });
    fireEvent.click(screen.getByRole("button", { name: "儲存記憶" }));
    expect(await screen.findByText("已有相同的記憶。")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "記憶內容" })).toHaveValue("Ask a question at the end.");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "取消" })).not.toBeInTheDocument());

    const current = () => screen.getByText("Ask a question at the end.").closest("article")!;
    fireEvent.click(within(current()).getByRole("button", { name: "移除" }));
    expect(screen.getByText(/移除這則記憶/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "保留" }));
    expect(screen.getByText("Ask a question at the end.")).toBeVisible();
    fireEvent.click(within(current()).getByRole("button", { name: "移除" }));
    fireEvent.click(screen.getByRole("button", { name: "移除記憶" }));
    await waitFor(() => expect(screen.queryByText("Ask a question at the end.")).not.toBeInTheDocument());
  });

  it("turns global memory use off and on and preserves the switch after failure", async () => {
    const client = createReviewMemoryClient();
    const view = render(<Harness client={client} failToggle/>);
    await screen.findByText("Use short, warm Cantonese sentences in captions.");
    const toggle = screen.getByRole("checkbox", { name: "在對話中使用" });
    fireEvent.click(toggle);
    expect(await screen.findByText("未能更新記憶開關，請再試一次。")).toBeVisible();
    expect(toggle).toBeChecked();
    view.unmount();

    render(<Harness client={client}/>);
    await screen.findByText("Use short, warm Cantonese sentences in captions.");
    const working = screen.getByRole("checkbox", { name: "在對話中使用" });
    fireEvent.click(working);
    await waitFor(() => expect(working).not.toBeChecked());
    expect(screen.getByText(/記憶已暫停。新回覆不會使用/)).toBeVisible();
    fireEvent.click(working);
    await waitFor(() => expect(working).toBeChecked());
  });

  it("keeps a dirty edit open when close is requested", async () => {
    const onClose = vi.fn();
    render(<Harness client={createReviewMemoryClient()} onClose={onClose}/>);
    const voice = await screen.findByText("Use short, warm Cantonese sentences in captions.");
    fireEvent.click(within(voice.closest("article")!).getByRole("button", { name: "編輯" }));
    fireEvent.change(screen.getByRole("textbox", { name: "記憶內容" }), { target: { value: "Still editing" } });
    fireEvent.click(screen.getByRole("button", { name: "關閉" }));
    expect(await screen.findByText("請先儲存或取消修改。")).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "關閉" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
