import { describe, expect, it } from "vitest";
import { createReviewRevisionChecklistClient } from "./revisionChecklist";

describe("review revision checklist client", () => {
  it("keeps checks separate per brand and filters removed checklist items", async () => {
    const client = createReviewRevisionChecklistClient();
    expect(await client.read(null, ["item-a", "item-b"])).toEqual([]);
    await client.setChecked({ brandId: null, itemId: "item-a", checked: true });
    await client.setChecked({ brandId: "brand-x", itemId: "item-b", checked: true });
    expect(await client.read(null, ["item-a", "item-b"])).toEqual(["item-a"]);
    expect(await client.read("brand-x", ["item-a", "item-b"])).toEqual(["item-b"]);
    expect(await client.read(null, ["item-b"])).toEqual([]);
    expect(await client.read(null, ["item-a", "item-b"])).toEqual([]);
  });

  it("unchecks a completed item and ignores blank identifiers", async () => {
    const client = createReviewRevisionChecklistClient();
    await client.setChecked({ brandId: "brand-x", itemId: "item-a", checked: true });
    expect(await client.setChecked({ brandId: "brand-x", itemId: "   ", checked: true })).toEqual(["item-a"]);
    expect(await client.read("brand-x", ["item-a"])).toEqual(["item-a"]);
    expect(await client.setChecked({ brandId: "brand-x", itemId: "item-a", checked: false })).toEqual([]);
    expect(await client.setChecked({ brandId: "brand-x", itemId: "   ", checked: true })).toEqual([]);
    expect(await client.read("brand-x", ["item-a"])).toEqual([]);
    expect(await client.read("brand-x", [])).toEqual([]);
  });
});