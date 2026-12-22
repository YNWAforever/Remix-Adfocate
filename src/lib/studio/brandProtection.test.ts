import { describe, expect, it } from "vitest";
import { defaultBrand } from "./brand";
import { brandTerms, missingBrandTerms } from "./brandProtection";

describe("AI draft brand phrase protection",()=>{
  it("protects only creator-authored names, platforms, guidelines and enabled memories",()=>{
    const profile={...defaultBrand.profile,name:"Island Coffee",business:"Coffee shop",audience:"Office workers",
      voice:"Warm",visual:"Film grain",platforms:"Instagram\nXiaohongshu",guidelines:"Always say 香港小店",
      memories:["Use #IslandCoffee","Keep prices factual"]};
    expect(brandTerms(profile)).toEqual(["Island Coffee","Instagram","Xiaohongshu","Always say 香港小店","Use #IslandCoffee","Keep prices factual"]);
    expect(brandTerms({...profile,memoryEnabled:false})).not.toContain("Use #IslandCoffee");
  });

  it("requires only brand phrases that occur in the edited passage",()=>{
    const terms=["Island Coffee","Hong Kong"];
    expect(missingBrandTerms("Visit Island Coffee in Hong Kong.","Visit our café.",terms)).toEqual(terms);
    expect(missingBrandTerms("Visit Island Coffee in Hong Kong.","Visit Island Coffee.",terms)).toEqual(["Hong Kong"]);
    expect(missingBrandTerms("Visit our café.","Meet us by the window.",terms)).toEqual([]);
  });
});
