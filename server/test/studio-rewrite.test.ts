// @vitest-environment node
import { expect, it, vi } from "vitest";
import { editRequest, applyEdit, parseEdit, resolveEdit } from "../../src/lib/studio/selectionRewrite";
import { earlierReplies } from "../../src/lib/studio/revision";
import { runAssistant } from "../lib/assistant/chat";

const source = "**Opening**\n\nHello 🌿\n\nHello 🌿\n\nKeep this closing.";
const start = source.lastIndexOf("Hello");
const span = {start,end:start+"Hello 🌿".length};
const history = [{role:"assistant" as const,content:source}];
const request = () => editRequest(source,0,span,"Sound friendlier",true);
const client = {} as Parameters<typeof runAssistant>[0];
const context = {title:"Test",topic:"creation",sources:[]};

it("patches only the selected repeated phrase, never streams a partial answer or offers tools",async()=>{
  const query = await request();
  expect(query).not.toContain("Hello");
  const chat = vi.fn().mockResolvedValue({content:"Welcome!",toolCalls:[]});
  const onDelta = vi.fn(), runToolFn = vi.fn();
  const result = await runAssistant(client,{query,history,studioContext:context,locale:"en",workspace:null},
    {provider:{chat,embed:vi.fn()},runToolFn,onDelta});
  expect(result.answer).toBe("**Opening**\n\nHello 🌿\n\nWelcome!\n\nKeep this closing.");
  expect(chat).toHaveBeenCalledOnce();
  const call=chat.mock.calls[0][0];
  expect(call.tools?.length ?? 0).toBe(0);
  expect(call.onDelta).toBeUndefined();
  expect(call.messages[0].content).not.toContain("Hello");
  expect(call.messages[0].content).toMatch(/product claims/);
  expect(call.messages.at(-1).content).toContain("Hello 🌿");
  expect(runToolFn).not.toHaveBeenCalled();
});

it("refuses changed or unavailable history without a model call",async()=>{
  const chat=vi.fn().mockResolvedValue({content:"No",toolCalls:[]});
  for(const content of ["different",""]) {
    const result=await runAssistant(client,{query:await request(),history:[{role:"assistant",content}],studioContext:context,locale:"en",workspace:null},
      {provider:{chat,embed:vi.fn()}});
    expect(result.limitations).toContain("selection_unavailable");
  }
  expect(chat).not.toHaveBeenCalled();
});

it("keeps a prior turn scoped and never truncates the suffix or splits an emoji",async()=>{
  const query = await editRequest(source,1,span,"自然一點",false);
  const target = parseEdit(query)!;
  const original = await resolveEdit([...history,{role:"user",content:"Next"},...history],target);
  expect(original?.passage).toBe("Hello 🌿");
  expect(applyEdit(original!," ")).toBeUndefined();
  expect(applyEdit(original!,"a".repeat(6000))).toBeUndefined();
  await expect(editRequest(source,0,{start,end:span.end-1},"Shorten",true)).rejects.toThrow();
});

it("compares with the targeted earlier answer, skipping the intervening conversation",async()=>{
  const query=await editRequest(source,1,span,"Shorter",true);
  const turns=[source,"A different question","Other answer",query,source.slice(0,start)+"Updated"+source.slice(span.end)];
  const versions=earlierReplies(turns.map((content,i)=>({
    role:i%2===0?"assistant":"user",content,id:String(i),created_at:"2026-12-14",
  })));
  expect(versions.map(turn=>turn.content)).toEqual([source]);
});

it("does not duplicate context when a model returns the complete revised answer",()=>{
  const parts={before:"Intro. ",passage:"Old.",after:" Unchanged."};
  expect(applyEdit(parts,"Intro. Better. Unchanged.")).toBe("Intro. Better. Unchanged.");
  expect(applyEdit(parts,"Better.")).toBe("Intro. Better. Unchanged.");
});

it("regenerates only the authorized answer as a new version with the creator's instructions",async()=>{
  const query=await editRequest(source,0,{start:0,end:source.length},"Give me three concise bullets",true,"regenerate");
  const chat=vi.fn().mockResolvedValue({content:"- One\n- Two\n- Three",toolCalls:[]});
  const result=await runAssistant(client,{query,history,studioContext:context,locale:"en",workspace:null},
    {provider:{chat,embed:vi.fn()}});
  expect(result.answer).toBe("- One\n- Two\n- Three");
  expect(chat).toHaveBeenCalledOnce();
  const call=chat.mock.calls[0][0];
  expect(call.tools).toBeUndefined();
  expect(call.messages[0].content).toMatch(/complete new version/);
  expect(call.messages[0].content).toMatch(/product claims/);
  expect(call.messages[0].content).not.toContain("three concise bullets");
  expect(JSON.parse(call.messages.at(-1).content)).toMatchObject({passage:source,instruction:"Give me three concise bullets"});
  expect(history[0].content).toBe(source);
  const stale=await runAssistant(client,{query,history:[],studioContext:context,locale:"en",workspace:null},
    {provider:{chat,embed:vi.fn()}});
  expect(stale.limitations).toContain("selection_unavailable");
  expect(chat).toHaveBeenCalledOnce();
});
