"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { openStore, portableBackup } = require("../electron/store.cjs");

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-crash-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return path.join(dir, "anikai.sqlite");
}
const anime = { id: 101, name: "Test", episodes: 3 };
const library = { 101: { anime, status: "Смотрю", rating: 8 } };
const source = { id: "local-1", timeline: "cut-1", name: "Test", type: "file", url: "anikai-media://abcd/video" };
async function position(time, title = anime, previous) {
  const { writeEpisode } = await import("../src/media-tools.mjs");
  return writeEpisode(previous, title, 2, source, time);
}

for (const stage of ["saved", "switch", "restore"]) {
  test("abrupt exit during " + stage + " preserves committed playback and library", async t => {
    const file = profile(t);
    const earlier = await position(12);
    const latest = await position(73.25, anime, earlier);
    const other = await position(5, { id: "libria-2", name: "Other" });
    // The child exits without store.close(). Interrupt the real transaction
    // after its SQL writes, immediately before SQLite sees COMMIT.
    const child = spawnSync(process.execPath, ["-e", `
      const { DatabaseSync } = require("node:sqlite");
      const { openStore } = require(process.argv[1]);
      const { stage, library, source, earlier, latest, other } = JSON.parse(process.argv[3]);
      const store = openStore(process.argv[2]);
      store.set("library", library);
      store.set("localMedia", {abcd:"synthetic.webm"});
      store.set("sources", {"101:2":[source]});
      store.saveProgress(earlier);
      store.saveProgress(latest);
      if (stage === "saved") process.exit(71);
      const exec = DatabaseSync.prototype.exec;
      DatabaseSync.prototype.exec = function (sql) {
        if (sql === "COMMIT") process.exit(72);
        return exec.call(this, sql);
      };
      if (stage === "switch") store.saveProgress(other);
      else store.restore({version:1, history:{}, library:{}});
    `, require.resolve("../electron/store.cjs"), file,
    JSON.stringify({ stage, library, source, earlier, latest, other })],
    { timeout: 15000, windowsHide: true, encoding: "utf8" });
    assert.equal(child.status, stage === "saved" ? 71 : 72, child.stderr);
    const recovered = openStore(file);
    try {
      assert.equal(recovered.integrity(), true);
      assert.deepEqual(recovered.load().library, library);
      assert.deepEqual(recovered.get("localMedia"), { abcd: "synthetic.webm" });
      assert.deepEqual(recovered.get("sources"), { "101:2": [source] });
      assert.deepEqual(recovered.recoveryPoints(), []);
      assert.deepEqual(recovered.get("history"), { 101: latest });
      const { episodePosition, resumeCards } = await import("../src/media-tools.mjs");
      const [row] = resumeCards(recovered.load().history);
      assert.equal(episodePosition(row, 2, source).time, 73.25);
      assert.equal(episodePosition(row, 1, source), null);
      assert.equal(episodePosition(row, 2, { id: "other" }), null);
      assert.deepEqual(portableBackup(recovered.load()).history, { 101: latest });
    } finally {
      recovered.close();
    }
    const legacy = new DatabaseSync(file);
    try {
      assert.deepEqual(JSON.parse(legacy.prepare("SELECT value FROM kv WHERE key='history'").get().value), { 101: latest });
      assert.equal(legacy.prepare("SELECT count(*) AS n FROM playback").get().n, 0);
    } finally {
      legacy.close();
    }
  });
}

test("switch titles, seek backwards, restore and clear without stale positions", async t => {
  const file = profile(t);
  const store = openStore(file);
  const other = await position(52, { id: "libria-3", name: "Other" });
  const first = await position(12);
  try {
    store.set("history", { 101: await position(110) });
    store.saveProgress(first);
    store.saveProgress(other);
    const history = { 101: first, "libria-3": other };
    assert.deepEqual(store.load().history, history);
    store.restore({ version: 1, library });
    assert.deepEqual(store.get("history"), history);
    store.restore({ version: 1, history: {} });
    assert.deepEqual(store.load().history, {});
    store.saveProgress(await position(55));
    store.restorePoint(store.recoveryPoints()[0].id);
    assert.deepEqual(store.get("history"), history);
    store.saveProgress(await position(90));
    store.set("history", {});
  } finally {
    store.close();
  }
  const reopened = openStore(file);
  try {
    assert.deepEqual(reopened.get("history"), {});
  } finally {
    reopened.close();
  }
});

test("a rejected checkpoint keeps the previous position and the history size limit", async t => {
  const store = openStore(profile(t));
  const row = await position(42);
  try {
    store.set("history", { old: { info: "a".repeat(9_997_000) } });
    store.saveProgress(row);
    for (const invalid of [null, { ...row, time: NaN }, { ...row, source: "" },
                           { ...row, info: "b".repeat(4000) }])
      assert.throws(() => store.saveProgress(invalid));
    assert.deepEqual(store.get("history")[101], row);
  } finally {
    store.close();
  }
});
