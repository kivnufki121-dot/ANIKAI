const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function syncRate() {
  const source = fs.readFileSync("mobile/playback.js", "utf8");
  const match = source.match(/function roomSyncRate\(drift, speed = 1\) \{[\s\S]*?\n  \}/);
  assert.ok(match, "playback must expose the room sync correction");
  return vm.runInNewContext("(" + match[0] + ")");
}

test("room sync correction speeds up when a guest is behind and stays bounded", () => {
  const rate = syncRate();
  assert.ok(rate(0.5, 1) > 1);
  assert.ok(rate(-0.5, 1) < 1);
  assert.equal(rate(10, 1), 1.08);
  assert.equal(rate(-10, 1), 0.92);
  assert.equal(rate(Number.NaN, 1.5), 1.5);
  assert.equal(rate(1, 10), 4);
});
