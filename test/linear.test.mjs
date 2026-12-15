// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { issuesByKey } from "../mods/cc-sync/linear.js";

test("issues the sidebar doesn't list are read by key, and one Linear doesn't know is left out", async () => {
  const original = globalThis.fetch, asked = [];
  globalThis.fetch = async (_url, init) => {
    const { variables } = JSON.parse(init.body);
    asked.push(variables.id);
    const issue = variables.id === "SOL-24"
      ? { identifier: "SOL-24", title: "Revoke sessions", url: "https://linear.app/x/issue/SOL-24", state: { name: "Done" }, labels: { nodes: [{ name: "work" }] } }
      : null;
    return issue
      ? { ok: true, status: 200, json: async () => ({ data: { issue } }) }
      : { ok: true, status: 200, json: async () => ({ errors: [{ message: "Entity not found" }] }) };
  };
  try {
    const found = await issuesByKey("key", ["SOL-24", "SOL-999", "SOL-24"]);
    assert.deepEqual(found, { "SOL-24": { title: "Revoke sessions", url: "https://linear.app/x/issue/SOL-24", state: "Done", labels: ["work"] } });
    assert.deepEqual(asked.sort(), ["SOL-24", "SOL-999"]);
  } finally { globalThis.fetch = original; }
});
