const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const check = import("../scripts/check-voices.mjs");
test("documented studio links are generated from the same season table as the actual player", async () => {
  const { catalog, matchesCatalog } = await check;
  const markdown = fs.readFileSync(
    path.join(__dirname, "../docs/voice-catalog.md"),
    "utf8",
  );
  assert.ok(matchesCatalog(markdown));
  assert.ok(matchesCatalog(catalog().replaceAll("\n", "\r\n")));
  assert.ok(!matchesCatalog(markdown.replace("AniStar", "Other")));
});
test("studio availability checks fail on placeholder pages or a different season year", async () => {
  const { validPage } = await check;
  for (const [site, body] of [
    ["AniDub", '<h2>Заголовок</h2><iframe id="playeriframe"></iframe>'],
    ["AniStar", '<h1>Заголовок</h1><div class="video_as"></div>'],
  ]) {
    const row = { site, year: 2020 };
    assert.ok(validPage(row, body + "/year/2020/"));
    assert.ok(!validPage(row, body + "/year/2021/"));
    assert.ok(!validPage(row, "/year/2020/"));
  }
});
test("the live check cannot follow unrelated media URLs", async () => {
  const { validPlaylist } = await check;
  assert.ok(validPlaylist("https://cache.libria.fun/title.m3u8?x=3"));
  for (const url of [
    "https://libria.fun.example.org/v.m3u8",
    "http://libria.fun/v.m3u8",
    "https://u@libria.fun/v.m3u8",
    "https://libria.fun/v.mp4",
    "https://libria.fun:9999/v.m3u8",
  ])
    assert.equal(validPlaylist(url), false);
});
