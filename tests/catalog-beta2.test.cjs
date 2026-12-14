const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { metadata, openSnapshots } = require("../electron/snapshot.cjs");
const { openStore, portableBackup } = require("../electron/store.cjs");
const { staticHandler } = require("../electron/static.cjs");
const { createLibria } = require("../electron/libria.cjs");
const { resolveGenre } = require("../electron/categories.cjs");
const tools = import("../src/media-tools.mjs");
const app = path.join(__dirname, "../direct-app/dist");

test("offline titles have unique IDs and match the correct seasons", async () => {
  const { offlineTitles: rows } = await tools;
  assert.equal(new Set(rows.map((a) => a.id)).size, 18);
  assert.equal(rows.find((a) => a.russian === "Сага о Винланде 2").id, 49387);
  assert.equal(rows.find((a) => a.russian === "Дороро").id, 37520);
  assert.ok(!rows.some((a) => [52034, 38524].includes(a.id)));
});
test("offline filters combine release, format, include/exclude and non-Russian aliases", async () => {
  const { offlineTitles: rows, filterOffline: pick } = await tools;
  assert.equal(pick(rows, { status: "released" }).length, 17);
  assert.deepEqual(
    pick(rows, {
      query: "dororo",
      include: ["action", "samurai"],
      exclude: ["comedy"],
    }).map((a) => a.id),
    [37520],
  );
  assert.deepEqual(
    pick(rows, { kind: "movie", year: 2016 }).map((a) => a.id),
    [32281],
  );
  assert.equal(
    pick(rows, { include: ["action"], exclude: ["action"] }).length,
    0,
  );
  assert.equal(pick(rows, { status: "ongoing" })[0].id, 21);
});
test("offline sorting keeps source order intact", async () => {
  const { offlineTitles: rows, filterOffline: pick } = await tools;
  const copy = [...rows];
  for (const [order, key] of [
    ["ranked", "score"],
    ["aired_on", "aired_on"],
  ]) {
    const list = pick(rows, { order });
    assert.ok(list.every((a, i) => !i || a[key] <= list[i - 1][key]));
  }
  assert.deepEqual(rows, copy);
});
test("packaged UI serves every bundled poster, panoramic art and Cyrillic font", async () => {
  const { offlineTitles: rows } = await tools;
  const serve = staticHandler(app);
  const jpg = rows
    .map((a) => "art/" + a.id + ".jpg")
    .concat(
      [32281, 40748, 16498, 1535, 5114].map(
        (id) => "art/" + id + "-banner.jpg",
      ),
    );
  for (const f of [
    ...jpg,
    "fonts/manrope-cyrillic-wght-normal.woff2",
    "fonts/manrope-latin-wght-normal.woff2",
  ]) {
    const response = await serve(new Request("anikai-app://app/" + f));
    assert.equal(response.status, 200, f);
    assert.equal(
      response.headers.get("content-type"),
      f.endsWith(".jpg") ? "image/jpeg" : "font/woff2",
    );
    assert.ok(Number(response.headers.get("content-length")) > 1000);
  }
});
test("direct package uses current controller, media module and desktop version", async () => {
  for (const file of ["controller.js", "media-tools.mjs"])
    assert.deepEqual(
      fs.readFileSync(path.join(app, file)),
      fs.readFileSync(path.join(__dirname, "../src", file)),
    );
  assert.equal(
    require("../direct-app/package.json").version,
    (await tools).appVersion,
  );
});
test("snapshots retain studio names and versioned public cover paths only", () => {
  const cache = openSnapshots(":memory:");
  try {
    const anime = {
      id: 123,
      name: "Test",
      studios: [{ name: " Test Studio ", url: "private" }],
      image: { original: "/system/animes/original/123.jpg?1711973439" },
    };
    cache.save("title", { list: [anime] });
    const saved = cache.get("title").list[0];
    assert.deepEqual(saved.studios, [{ name: "Test Studio" }]);
    assert.equal(
      saved.image.original,
      "https://shikimori.io/system/animes/original/123.jpg",
    );
    assert.equal(
      metadata({
        ...anime,
        image: { original: "/system/animes/original/123.jpg?token=private" },
      }).image,
      undefined,
    );
  } finally {
    cache.close();
  }
});
test("parallel requests share one AniLiberty response", async () => {
  let count = 0;
  const provider = createLibria(async () => {
    count++;
    return { ok: true, json: async () => ({ data: [] }) };
  });
  const results = await Promise.all([
    provider.catalog(),
    provider.catalog(),
    provider.catalog(),
  ]);
  assert.equal(count, 1);
  assert.deepEqual(results[0], results[2]);
});
test("bad variant metadata never changes the database or creates recovery points", () => {
  const db = openStore(":memory:");
  try {
    db.set("settings", { theme: "light" });
    for (const height of [-1, 0, "720", null]) {
      const source = {
        id: "one",
        name: "Test",
        url: "https://example.test/stream",
        variants: [{ url: "https://example.test/low", height }],
      };
      const payload = {
        version: 1,
        settings: { theme: "dark" },
        sources: { "123:1": [source] },
      };
      assert.throws(() => db.restore(payload));
      assert.deepEqual(portableBackup(payload).sources, { "123:1": [] });
    }
    assert.deepEqual(db.get("settings"), { theme: "light" });
    assert.deepEqual(db.recoveryPoints(), []);
  } finally {
    db.close();
  }
});
test("genre references recognize the catalogue’s Russian spelling", () => {
  assert.equal(
    resolveGenre("shounen", [{ id: 27, russian: "Сёнен" }], "shiki"),
    27,
  );
});
