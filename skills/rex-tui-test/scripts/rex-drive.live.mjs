import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

// Opt in with npm run test:live. Only interact with the fixture we launch.
const rex = (...args) => execFileSync("rex", args, { encoding: "utf8", timeout: 15000 });
const fixture = `
  console.log("scrollback only");
  console.log("padding\\n".repeat(100));
  console.log("ready [1]");
  process.stdin.on("data", data => {
    const line = data.toString().trim();
    if (line === "long") console.log(("x".repeat(70) + "\\n").repeat(15000));
    console.log("received " + line);
  });
`;

test("drive a disposable Rex terminal", async t => {
  const created = JSON.parse(rex("new", "tui-test-" + randomUUID(), "--json",
    "--shell=none", "--", process.execPath, "-e", fixture));
  const session_id = created.session_id;
  const block_id = created.initial_windows[0].block_ids[0];
  const target = ["-s", session_id, "-b", block_id];
  t.after(async () => {
    rex("send-key", ...target, "ctrl+c");
    for (let i = 0; i < 30; i++) {
      const state = JSON.parse(rex("session", "inspect", session_id, "--json"));
      assert.equal(state.session_id, session_id);
      if (!state.windows?.length) {
        rex("kill", session_id);
        return;
      }
      await sleep(100);
    }
    assert.fail("Fixture still running in " + session_id);
  });

  function drive(steps, options = {}) {
    const result = spawnSync("rex", [
      "do", ...target, join(import.meta.dirname, "rex-drive.lua"), "--args", "-", "--json",
    ], {
      input: JSON.stringify({ session_id, block_id, steps, ...options }),
      encoding: "utf8",
      timeout: 15000,
    });
    assert.ifError(result.error);
    return result;
  }

  await t.test("rejects missing or mismatched IDs and malformed steps before input", () => {
    const input = { text: "unwanted" };
    for (const options of [{ session_id: undefined }, { block_id: "block:other" }]) {
      const rejected = drive([input], options);
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, /matching the Rex target/);
    }
    for (const step of [{ resize: [0, 12] }, { keys: "enter" }, { text: "a", wait: "b" }]) {
      const rejected = drive([input, step]);
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, /invalid step 2/);
    }
  });

  await t.test("ignores scrollback and stops on timeout with the visible frame", () => {
    const result = drive([
      { wait: "ready [1]" }, { wait: "scrollback only" }, { text: "unwanted" },
    ], { timeout: 0.5 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /step 2 .*timed out/);
    assert.match(result.stderr, /ready \[1\]/);
  });

  await t.test("literal text, batched keys and named captures at both sizes", () => {
    const result = drive([
      { resize: [60, 12] }, { text: "literal .* [1]" }, { keys: ["x", "enter"] },
      { wait: "received literal .* [1]x" }, { capture: "narrow" },
      { resize: [120, 24] }, { wait: "received literal .* [1]x" }, { capture: "wide" },
    ]);
    assert.equal(result.status, 0, result.stderr);
    const screens = JSON.parse(result.stdout);
    for (const [name, width, height] of [["narrow", 60, 12], ["wide", 120, 24]]) {
      const { columns, rows, text } = screens[name];
      assert.deepEqual([columns, rows], [width, height]);
      assert.equal(text.split("\n").length, rows);
      assert.ok(text.includes("received literal .* [1]x"));
      assert.doesNotMatch(text, /scrollback only|unwanted/);
    }
  });

  await t.test("captures the visible tail beyond Rex's single-reply limit", () => {
    const result = drive([
      { text: "long" }, { keys: ["enter"] }, { wait: "received long" }, { capture: "last" },
    ]);
    assert.equal(result.status, 0, result.stderr);
    const { text, rows } = JSON.parse(result.stdout).last;
    assert.equal(text.split("\n").length, rows);
    assert.match(text, /received long/);
    assert.doesNotMatch(text, /literal|ready/);
  });
});
