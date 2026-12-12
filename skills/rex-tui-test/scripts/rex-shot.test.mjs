import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { encode } from "./render.mjs";

const target = ["-s", "session:example", "-b", "block:example"];

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "rex-shot-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // Refuse any command that could read a different pane.
  writeFileSync(
    join(cwd, "rex"),
    `#!/bin/sh
case "$*" in
  "block call -s session:example -b block:example size")
    if test -f resize && test -f captured; then
      echo '{"columns":40,"rows":2}'
    else
      echo '{"columns":16,"rows":2}'
    fi ;;
  "capture -s session:example -b block:example --format=vt")
    touch captured
    printf 'scrollback\\r\\n\\033[31mvisible\\033[0m\\r\\n\\r\\n' ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );
  const run = (...args) => {
    const result = spawnSync(join(import.meta.dirname, "rex-shot"), args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, PATH: cwd + ":" + process.env.PATH },
    });
    assert.ifError(result.error);
    return result;
  };
  return { run, cwd };
}

test("PNG keeps blank rows, crops scrollback and preserves an existing file", t => {
  const { run, cwd } = fixture(t);
  const path = join(cwd, "capture.png");
  const result = run(...target, "-o", path);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(statSync(path).mode & 0o077, 0);
  const expected = encode({
    columns: 16,
    rows: 2,
    frames: [{ lines: ["\x1b[31mvisible\x1b[0m", ""] }],
  });
  assert.deepEqual(readFileSync(path), expected);
  writeFileSync(path, "existing");
  assert.notEqual(run(...target, "-o", path).status, 0);
  assert.equal(readFileSync(path, "utf8"), "existing");
});

test("an idle terminal becomes one GIF frame", t => {
  const { run, cwd } = fixture(t);
  const result = run(...target, "-o", "idle.gif", "--seconds", "0.3");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 frame/);
  assert.equal(readFileSync(join(cwd, "idle.gif")).toString("ascii", 0, 6), "GIF89a");
});

test("concealed text takes space without appearing in the capture", () => {
  const png = line => encode({ columns: 16, rows: 1, frames: [{ lines: [line] }] });
  assert.deepEqual(png("\x1b[8msecret\x1b[0mOK"), png("      OK"));
});

test("a resize aborts without writing a partial GIF", t => {
  const { run, cwd } = fixture(t);
  writeFileSync(join(cwd, "resize"), "");
  const result = run(...target, "-o", "resize.gif");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /resized/);
  assert.ok(!existsSync(join(cwd, "resize.gif")));
});

test("missing targets and invalid durations fail before capture", t => {
  const { run, cwd } = fixture(t);
  for (const args of [[], target.slice(0, 2), target.slice(2), [...target, "--seconds", "0"]]) {
    assert.notEqual(run(...args, "-o", "bad.gif").status, 0);
  }
  assert.ok(!existsSync(join(cwd, "captured")));
});
