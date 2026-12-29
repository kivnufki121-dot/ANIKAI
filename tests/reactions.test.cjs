const test = require("node:test");
const assert = require("node:assert/strict");
const { roomReaction } = require("../electron/room-media.cjs");

test("room reactions accept only the bounded emoji allowlist", () => {
  for (const emoji of ["👍", "❤️", "😂", "👏", "😮"]) assert.equal(roomReaction(emoji), emoji);
  for (const value of ["", "🔥", "👍👍", null, 1, { emoji: "👍" }]) assert.equal(roomReaction(value), null);
});
