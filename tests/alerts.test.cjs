const test = require("node:test"),
  assert = require("node:assert/strict");
test("dub alerts ignore first snapshot, missing items and duplicate notifications", async () => {
  const { episodeChanges } = await import("../src/alerts.mjs");
  const ep = (ordinal, height) => ({
    ordinal,
    sources: [{ variants: [{ height }] }],
  });
  const a = episodeChanges(null, [ep(1, 720)]);
  assert.deepEqual(a.messages, []);
  const b = episodeChanges(a.current, [ep(1, 1080), ep(2, 720)]);
  assert.equal(b.messages.length, 2);
  assert.equal(episodeChanges(b.current, [ep(2, 720)]).messages.length, 0);
  assert.equal(episodeChanges(b.current, []).current[1], 1080);
});
