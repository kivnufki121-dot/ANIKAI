const test = require("node:test"),
  assert = require("node:assert/strict");
const { query } = require("../electron/catalog.cjs");
test("search matches Japanese, Russian, English aliases and a typo", async () => {
  const { nearTitle } = await import("../src/search.mjs");
  const a = {
    russian: "Атака титанов",
    english: ["Attack on Titan"],
    japanese: ["進撃の巨人"],
  };
  for (const title of ["進撃の巨人", "АТАКА титанов", "Attack on TITAN"])
    assert.equal(nearTitle(a, title), 9);
  assert.ok(nearTitle(a, "Атака титнов") > 0);
  assert.equal(nearTitle(a, "тигр"), 0);
});
test("studio and score reach the catalogue only within range", () => {
  assert.equal(query({ studio: "569" }).get("studio"), "569");
  assert.equal(query({ score: 8 }).get("score"), "8");
  for (const s of [-1, 0, "5,4", "1&censored=false", 100000000])
    assert.equal(query({ score: s, studio: s }).has("studio"), false);
});
