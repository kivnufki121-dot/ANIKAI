"use strict";
// Two independent Electron processes use the same disposable library.
// The first exits during playback, without pagehide or store.close().
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const id = "test-film";

if (!process.versions.electron) {
  const { DatabaseSync } = require("node:sqlite");
  const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "anikai-resume-"));
  const file = path.join(root, "anikai.sqlite");
  try {
    for (const phase of ["play", "resume"]) {
      const child = spawnSync(process.argv[2] || require("electron"),
        [__filename, "--smoke-test", "--disable-gpu", phase, file],
        { windowsHide: true, timeout: 50000, encoding: "utf8" });
      console.log(child.stdout);
      assert.equal(child.status, 0, child.stderr || String(child.error));
      assert.ok(child.stdout.includes("PASS " + phase));
      if (phase === "play") {
        const db = new DatabaseSync(file);
        try {
          assert.ok(db.prepare("SELECT payload FROM playback WHERE title=?").get(id));
          assert.equal(db.prepare("SELECT value FROM kv WHERE key='history'").get(), undefined);
        } finally {
          db.close();
        }
      }
    }
  } finally {
    fs.rmSync(root, { force: true, recursive: true, maxRetries: 3, retryDelay: 200 });
  }
} else {
  if (!process.argv.includes("--smoke-test")) throw Error("Isolated profile required");
  const { app } = require("electron");
  const [phase, file] = process.argv.slice(-2);
  const anime = { id, name: "Synthetic clip", episodes: 1, kind: "movie" };
  const source = { id: "local-1", name: "Test", type: "file", url: "anikai-media://abcd/video" };
  const store = require("../electron/store.cjs");
  const open = store.openStore;
  store.openStore = () => {
    const db = open(file);
    if (phase === "play") {
      db.set("localMedia", { abcd: path.resolve(__dirname, "../public/audio-test.mkv") });
      db.set("sources", { [id + ":1"]: [source] });
    }
    return db;
  };
  require("../electron/catalog.cjs").catalog = async () => [anime];
  require("../electron/schedule.cjs").createCalendar = () => async () => ({ items: [] });
  require("../electron/libria.cjs").createLibria = () => ({
    catalog: async () => ({ list: [], hasMore: false }),
  });
  app.on("browser-window-created", (_, win) => win.hide());
  const watchdog = setTimeout(() => app.exit(1), 40000);
  async function scenario(phase, id) {
    const byId = name => document.getElementById(name);
    const video = byId("video");
    const wait = async (check, label) => {
      for (let i = 0; i < 250; i++) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      throw Error("Timeout: " + label + " " + JSON.stringify({
        ready: video.readyState, time: video.currentTime, duration: video.duration,
        seeking: video.seeking, source: byId("dub").value, status: byId("playerStatus").textContent,
        history: (await window.anikai.load()).history?.[id],
      }));
    };
    video.muted = true;
    if (phase === "play") {
      await wait(() => byId("cards").innerText.includes("Synthetic clip"), "catalog");
      document.querySelector("#cards .poster").click();
      const status = document.querySelector('[aria-label="Статус в медиатеке"]');
      status.selectedIndex = 1;
      status.dispatchEvent(new Event("change"));
      await video.play();
      const times = [];
      await wait(async () => {
        const row = (await window.anikai.load()).history?.[id];
        if (row && times.at(-1) !== row.time) times.push(row.time);
        return times.length >= 2 && !video.paused;
      }, "two periodic saves");
      return { times };
    }
    const data = await window.anikai.load();
    const row = data.history[id];
    if (!data.library[id] || data.localMedia) throw Error("Invalid library after restart");
    document.querySelector("#homeContinueRows .continue-card").click();
    await wait(() => video.readyState >= 2 && !video.seeking && video.currentTime >= 1, "resume");
    return { time: video.currentTime, saved: row.time, source: byId("dub").value };
  }
  require("../electron/smoke.cjs").smoke = async win => {
    try {
      const result = await win.webContents.executeJavaScript(
        `(${scenario})("${phase}","${id}")`, true);
      if (phase === "play") {
        assert.ok(result.times[1] > result.times[0]);
      } else {
        assert.equal(result.source, source.id);
        assert.ok(Math.abs(result.time - result.saved) < 0.25);
      }
      console.log("PASS " + phase, JSON.stringify(result));
      clearTimeout(watchdog);
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  };
  require("../electron/main.cjs");
}
