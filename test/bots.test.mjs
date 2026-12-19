// node --test
// Bots from all machines, the cache remote answers live in, and the Herdr records a selected bot is focused by
// (mods/cc-bots/bots.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CACHE_MS, addressMachine, addressOf, cacheHit, cachePut, combineBots, dueHosts, markRunning, parseBots, parseCache, startedAddress, stateOf, tabForTerminal, terminalForBot, visibleBots } from "../mods/cc-bots/bots.js";

const row = (name, more = {}) => ({ name, command: ["pi"], error: null, hc_error: null, terminal: null, ...more });

test("a bot's terminal address is machine-qualified on another machine and bare here", () => {
  assert.equal(addressOf(null, "t42"), "t42");
  assert.equal(addressOf(undefined, "t42"), "t42");
  assert.equal(addressOf("d7l", "t42"), "d7l/t42");
  assert.equal(addressOf("d7l", "d7l/t42"), "d7l/t42");
  assert.equal(addressOf("d7l", null), null);
  assert.equal(addressMachine("d7l/t42"), "d7l");
  assert.equal(addressMachine("t42"), null);
});

test("hc-bot list rows become one uniform shape per machine", () => {
  const local = parseBots(null, [
    row("triage", { terminal: { address: "t42", status: "idle" } }),
    row("stopped", { command: null, error: "bad bot.toml" }),
  ]);
  assert.deepEqual(local.map((b) => ({ id: b.id, name: b.name, machine: b.machine, address: b.address, status: b.status, error: b.error })),
    [
      { id: ":triage", name: "triage", machine: null, address: "t42", status: "idle", error: null },
      { id: ":stopped", name: "stopped", machine: null, address: null, status: null, error: "bad bot.toml" },
    ]);
  const remote = parseBots("d7l", [row("reviewer", { terminal: { address: "t9", status: "blocked" }, hc_error: "hc ls failed" })]);
  assert.deepEqual(remote.map((b) => ({ id: b.id, machine: b.machine, address: b.address, status: b.status, hcError: b.hcError })),
    [{ id: "d7l:reviewer", machine: "d7l", address: "d7l/t9", status: "blocked", hcError: "hc ls failed" }]);
  assert.throws(() => parseBots(null, { nope: true }), /didn't print a list/);
});

test("all machines' bots combine into one list, sorted by name and then machine", () => {
  const list = combineBots([
    { machine: "d7l", bots: parseBots("d7l", [row("triage", { terminal: { address: "t9", status: null } })]) },
    { machine: null, bots: parseBots(null, [row("triage"), row("alpha")]) },
  ]);
  assert.deepEqual(list.map((b) => `${b.name}@${b.machine ?? "local"}`), ["alpha@local", "triage@local", "triage@d7l"]);
  assert.equal(list[2].address, "d7l/t9");
});

test("a bot's state says stopped, running, invalid or unknown", () => {
  assert.equal(stateOf({ address: null }), "stopped");
  assert.equal(stateOf({ address: "t1", status: null }), "running");
  assert.equal(stateOf({ address: "t1", status: "idle" }), "idle");
  assert.equal(stateOf({ address: "t1", error: "bad config" }), "config error");
  assert.equal(stateOf({ address: "t1", hcError: "hc failed" }), "unknown");
});

test("the query finds bots by name, machine, state or command", () => {
  const bots = [
    { name: "triage", machine: null, command: ["pi", "--model", "x"], address: null },
    { name: "reviewer", machine: "d7l", command: ["claude"], address: "d7l/t9", status: "blocked" },
  ];
  assert.deepEqual(visibleBots(bots, "").map((b) => b.name), ["triage", "reviewer"]);
  assert.deepEqual(visibleBots(bots, "triage").map((b) => b.name), ["triage"]);
  assert.deepEqual(visibleBots(bots, "d7l blocked").map((b) => b.name), ["reviewer"]);
  assert.deepEqual(visibleBots(bots, "claude").map((b) => b.name), ["reviewer"]);
  assert.deepEqual(visibleBots(bots, "nothing"), []);
});

test("an exact name still matches when lowercasing a character expands it", () => {
  const bots = [
    { name: "İstanbul", machine: null, command: ["pi"], address: null },
    { name: "other", machine: null, command: ["pi"], address: null },
  ];
  assert.deepEqual(visibleBots(bots, "İstanbul").map((b) => b.name), ["İstanbul"]);
  assert.deepEqual(visibleBots(bots, "i̇stanbul").map((b) => b.name), ["İstanbul"]);
});

test("the query matches bots fuzzily, best first, every word in any field", () => {
  const bots = [
    { name: "triage-backup", machine: "d7l", command: ["pi"], address: null },
    { name: "reviewer", machine: "d7l", command: ["claude"], address: "d7l/t9", status: "blocked" },
    { name: "triage", machine: null, command: ["pi"], address: null },
  ];
  // The characters have to come in order, anywhere in the text, without finishing a word.
  assert.deepEqual(visibleBots(bots, "trbk").map((b) => b.name), ["triage-backup"]);
  assert.deepEqual(visibleBots(bots, "tbg"), []);
  // Case is not part of it, and words may land in different fields.
  assert.deepEqual(visibleBots(bots, "D7L BLOCKED").map((b) => b.name), ["reviewer"]);
  // A tighter match and the bot's own name rank above a scattered or command-only one.
  assert.deepEqual(visibleBots(bots, "triage").map((b) => b.name), ["triage", "triage-backup"]);
  const command = [
    { name: "reviewer", machine: null, command: ["claude"], address: null },
    { name: "claude-bot", machine: null, command: ["pi"], address: null },
  ];
  assert.deepEqual(visibleBots(command, "claude").map((b) => b.name), ["claude-bot", "reviewer"]);
  // Ties keep the order the bots came in.
  assert.deepEqual(visibleBots(bots, "pi").map((b) => b.name), ["triage-backup", "triage"]);
});

test("the bot picker carries the same fuzzy matcher as the tab picker", () => {
  const read = (mod) => readFileSync(new URL(`../mods/${mod}/fuzzy.js`, import.meta.url), "utf8");
  assert.equal(read("cc-bots"), read("cc-picker"));
});

test("remote machines are asked only when their cached list is missing or stale", () => {
  const now = 1_000_000;
  const cache = cachePut({}, "d7l", parseBots("d7l", [row("triage")]), now - 1_000);
  assert.deepEqual(dueHosts([null, "d7l"], cache, now), [null]);
  assert.deepEqual(dueHosts([null, "d7l"], cache, now + CACHE_MS), [null, "d7l"]);
  assert.ok(cacheHit(cache, "d7l", now));
  assert.equal(cacheHit(cache, "d7l", now + CACHE_MS), null);
  assert.deepEqual(parseCache("not json"), {});
  assert.deepEqual(parseCache(JSON.stringify({ d7l: { bots: "no", at: 1 }, d9l: { bots: [], at: 2 } })), { d9l: { bots: [], at: 2 } });
});

test("starting a bot updates its cached row without renewing the whole machine's cache", () => {
  const cache = cachePut({}, "d7l", parseBots("d7l", [row("triage"), row("other")]), 10);
  const next = markRunning(cache, "d7l", "triage", "d7l/t9");
  assert.equal(next.d7l.bots[0].address, "d7l/t9");
  assert.equal(next.d7l.bots[1].address, null);
  assert.equal(next.d7l.at, 10);
  assert.equal(cache.d7l.bots[0].address, null);
});

test("hc-bot's label finds its terminal on the right machine, and its pane and tab are the focus target", () => {
  const terminals = [
    { address: "t1", state: "live", labels: { "hc-bot": "triage" } },
    { address: "d7l/t9", state: "live", labels: { "hc-bot": "triage" } },
    { address: "d7l/t10", state: "dead", labels: { "hc-bot": "reviewer" } },
  ];
  assert.equal(terminalForBot(terminals, null, "triage").address, "t1");
  assert.equal(terminalForBot(terminals, "d7l", "triage").address, "d7l/t9");
  assert.equal(terminalForBot(terminals, "d7l", "reviewer"), null);
  assert.equal(terminalForBot(terminals, "d9z", "triage"), null);
  const panes = [{ pane: "p1", tab: "tab1", terminal: "t1" }, { pane: "p2", tab: "tab2", terminal: "d7l/t9" }];
  assert.deepEqual(tabForTerminal(panes, "d7l/t9"), { pane: "p2", tab: "tab2" });
  assert.equal(tabForTerminal(panes, "nope"), null);
});

test("hc-bot start's printed address is normalized for its machine", () => {
  assert.equal(startedAddress(null, '{"address":"t42","started":true}'), "t42");
  assert.equal(startedAddress("d7l", '{"address":"t9","started":true}'), "d7l/t9");
  assert.equal(startedAddress("d7l", "not json"), null);
  assert.equal(startedAddress("d7l", '{"started":true}'), null);
});
