import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { SavedOutputCards } from "./SavedOutputCards";
import type { StudioBrief } from "@/lib/studio/types";
vi.mock("@/lib/i18n",()=>({useI18n:()=>({lang:"zh"})}));
const old: StudioBrief={id:"old",thread_id:"thread",version:1,created_at:"2026-11-05T00:00:00Z",sections:[{id:"s",text:"SECRET_UNAVAILABLE",sourceIds:["missing"]}]};
const latest: StudioBrief={...old,id:"new",version:2,sections:[{id:"s2",text:"My new idea",sourceIds:[]}]};
it("renders private versions, latest by maximum version, and safe read-only preview",()=>{
  const onCopy=vi.fn();render(<SavedOutputCards threadId="thread" briefs={[old,latest]} sources={[]} onCopy={onCopy}/>);
  expect(screen.getByText("最新版本")).toBeInTheDocument();expect(screen.getAllByText("私人")).toHaveLength(2);
  expect(document.body).not.toHaveTextContent("SECRET_UNAVAILABLE");
  expect(screen.getByRole("button",{name:"複製簡報 v1 成新草稿"})).toBeDisabled();
  fireEvent.click(screen.getByText("預覽簡報 v2"));expect(onCopy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"複製簡報 v2 成新草稿"}));expect(onCopy).toHaveBeenCalledWith("new");
});
it("explains command blocking and handles empty history",()=>{
  const view=render(<SavedOutputCards threadId="thread" briefs={[latest]} sources={[]} disabledReason="請先確認結果" onCopy={vi.fn()}/>);
  expect(screen.getByRole("button")).toBeDisabled();expect(screen.getByText("請先確認結果")).toBeVisible();
  view.rerender(<SavedOutputCards threadId="thread" briefs={[]} sources={[]} onCopy={vi.fn()}/>);
  expect(screen.getByText("保存後會在這裡找到成果。")).toBeVisible();
});

it("shows what changed between saved versions",()=>{
  const v1: StudioBrief={id:"v1",thread_id:"thread",version:1,created_at:"2026-11-05T00:00:00Z",sections:[
    {id:"s1",text:"Old line",sourceIds:[]},{id:"s2",text:"Removed line",sourceIds:[]},
  ]};
  const v2: StudioBrief={id:"v2",thread_id:"thread",version:2,created_at:"2026-11-06T00:00:00Z",sections:[
    {id:"s1",text:"New line",sourceIds:[]},{id:"s3",text:"Added line",sourceIds:[]},
  ]};
  render(<SavedOutputCards threadId="thread" briefs={[v2,v1]} sources={[]} onCopy={vi.fn()}/>);
  fireEvent.click(screen.getByText("比較 v1 與 v2"));
  const diff = within(document.querySelector(".s-saved-diff") as HTMLElement);
  expect(diff.getByText("Old line")).toBeInTheDocument();
  expect(diff.getByText("New line")).toBeInTheDocument();
  expect(diff.getByText("Added line")).toBeInTheDocument();
  expect(diff.getByText("Removed line")).toBeInTheDocument();
  expect(diff.getByText(/修改 1 段/)).toBeInTheDocument();
});
