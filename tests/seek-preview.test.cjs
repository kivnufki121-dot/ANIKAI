const { test } = require("node:test");
const assert = require("node:assert/strict");

test("seek preview formats short, hour-long and unavailable positions", async () => {
  const { formatMediaTime } = await import("../src/media-tools.mjs");
  assert.equal(formatMediaTime(0), "0:00");
  assert.equal(formatMediaTime(125.9), "2:05");
  assert.equal(formatMediaTime(3661.9), "1:01:01");
  assert.equal(formatMediaTime(Infinity), "—");
  assert.equal(formatMediaTime(-1), "—");
});
