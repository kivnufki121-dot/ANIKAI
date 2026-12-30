"use strict";
// Exercise the packaged UI, real IPC and SQLite. Only the two providers are
// simulated. Record milestones instead of asserting host-dependent timings.
const started = Date.now();
const { app } = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const catalog = require("../electron/catalog.cjs");
const snapshots = require("../electron/snapshot.cjs");
const assets = require("../electron/static.cjs");
if (!process.argv.includes("--smoke-test")) throw Error("Isolated profile required");
const warm = process.argv.includes("--warm");
const baseline = process.argv.includes("--baseline");
const times = {};
const calls = [];
const watchdog = setTimeout(() => app.exit(1), 30000);
app.on("browser-window-created", (_, win) => win.hide());

function titles(source) {
  return Array.from({ length: 18 }, (_, i) => ({
    id: source === "B" ? "libria-" + (i + 1) : 50001 + i,
    name: source + " " + i,
    kind: "tv",
    score: 8,
    ...(source === "B"
      ? { provider: "libria", providerId: i + 1, shikimoriId: 50010 + i }
      : {}),
  }));
}
async function provider(name, ms) {
  calls.push(name);
  times[name + "Start"] = Date.now();
  await delay(ms);
  times[name + "End"] = Date.now();
  return titles(name);
}
catalog.catalog = () => provider("A", 120);
require("../electron/libria.cjs").createLibria = () => ({
  catalog: async () => ({ list: await provider("B", 850), hasMore: false }),
});
if (warm) {
  const open = snapshots.openSnapshots;
  snapshots.openSnapshots = (filename) => {
    const cache = open(filename);
    const key = catalog.query({ order: "popularity" }).toString();
    cache.save("Shikimori:" + key, { list: titles("Cached"), hasMore: true });
    cache.close();
    return open(filename);
  };
}

// Insert a test-only observer before mount, without changing production files.
const serve = assets.staticHandler;
assets.staticHandler = (root) => {
  const handle = serve(root);
  return async (request) => {
    const response = await handle(request);
    if (new URL(request.url).pathname !== "/boot.mjs") return response;
    const observer = `
      window.catalogFrames = [];
      const grid = document.getElementById("cards");
      new MutationObserver(() => {
        const cards = grid.querySelectorAll(".tile");
        if (!cards[0]?.querySelector(".poster")?.onclick) return;
        const title = cards[0].querySelector("h3").textContent;
        const phase = title === "Cached 0" ? "cache" :
          title === "A 0" ? (cards.length === 27 ? "all" : "first") : "local";
        window.catalogFrames.push({phase, count:cards.length, at:Date.now()});
      }).observe(grid, {childList:true});
    `;
    return new Response(observer + await response.text(), {
      headers: { "Content-Type": "text/javascript; charset=utf-8" },
    });
  };
};
require("../electron/smoke.cjs").smoke = async (win) => {
  try {
    const frames = await win.webContents.executeJavaScript(`(async () => {
      for (let i=0; i<200; i++) {
        if (window.catalogFrames?.at(-1)?.phase === "all") return window.catalogFrames;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      throw Error("No merged catalog: " + JSON.stringify(window.catalogFrames));
    })()`);
    const ms = (at) => at - started;
    console.log("CATALOG " + JSON.stringify({
      warm, calls, requests: Object.fromEntries(Object.entries(times).map(([k,v])=>[k,ms(v)])),
      frames: frames.map(({phase,count,at})=>({phase,count,ms:ms(at)})),
    }));
    assert.deepEqual(calls.sort(), ["A", "B"]);
    assert.equal(frames.at(-1).count, 27);
    if (!baseline) {
      const phases = frames.map((f) => f.phase);
      if (warm) assert.deepEqual(phases, ["cache", "all"]);
      else {
        assert.equal(phases[0], "local");
        assert.equal(phases.at(-1), "all");
        assert.ok(phases.every((phase) => ["local", "first", "all"].includes(phase)));
      }
      assert.ok(frames.at(-2).at < times.BEnd);
    }
    clearTimeout(watchdog);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
};
require("../electron/main.cjs");
