import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { readJsonObject } from "./requestBody.js";

const app = new Hono().post("/", async (c) => c.json(await readJsonObject(c)));
const post = async (body: string) => (await app.request("/", { method: "POST", body })).json();

describe("readJsonObject", () => {
  it("returns the parsed object", async () => {
    expect(await post('{"a":1}')).toEqual({ a: 1 });
  });
  it.each(["null", "[]", "[1]", '"x"', "3", "true", "{bad", ""])("reads %j as an empty object", async (body) => {
    expect(await post(body)).toEqual({});
  });
});
