"use strict";
// Exercise the real packaged players in a temporary Electron profile.
const { app } = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
if (!process.argv.includes("--smoke-test")) throw Error("Isolated profile required");
const baseline = process.argv.includes("--baseline");
const rounds = process.argv.includes("--stress") ? 48 : process.argv.includes("--long") ? 12 : 4;
const watchdog = setTimeout(() => app.exit(1), 150000);
app.on("browser-window-created", (_, win) => win.hide());
require("../electron/catalog.cjs").catalog = async () => [];
require("../electron/libria.cjs").createLibria = () => ({
  catalog: async () => ({ list: [], hasMore: false }),
});

// Keep only weak references. No instrumentation ships in the application.
const assets = require("../electron/static.cjs");
const serve = assets.staticHandler;
assets.staticHandler = (root) => {
  const handle = serve(root);
  return async request => {
    const response = await handle(request);
    if (new URL(request.url).pathname !== "/controller.js") return response;
    const source = (await response.text())
      .replace("hls = instance;", "hls = instance; refs.hls.push(new WeakRef(instance));")
      .replace("dash = instance;", "dash = instance; refs.dash.push(new WeakRef(instance));")
      .replace('history = get("history", {}),',
        'history = {demo:{episodes:{1:{positions:[{source:"demo-local",time:1}]}}}},');
    return new Response("const refs = window.playerRefs = {hls:[],dash:[]};\n" + source, {
      headers: { "Content-Type": "text/javascript; charset=utf-8" },
    });
  };
};

async function play(id) {
  const video = document.getElementById("video");
  video.muted = true;
  document.getElementById(id).click();
  for (let i = 0; i < 250 && (!video.videoWidth || video.readyState < 2); i++) {
    if (video.error) throw Error(id + ": " + video.error.message);
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  if (!video.videoWidth) throw Error(id + ": no decoded frame");
  await video.play();
  await new Promise(resolve => setTimeout(resolve, 150));
  document.getElementById("back").click();
  if (video.hasAttribute("src") || video.srcObject || !video.paused)
    throw Error(id + ": still attached");
}

require("../electron/smoke.cjs").smoke = async win => {
  const wc = win.webContents;
  const run = script => wc.executeJavaScript(script, true);
  const command = (name, args) => wc.debugger.sendCommand(name, args);
  async function measure(round) {
    await delay(350);
    await command("HeapProfiler.collectGarbage");
    await delay(100);
    await command("HeapProfiler.collectGarbage");
    const { usedSize } = await command("Runtime.getHeapUsage");
    const { jsEventListeners, nodes } = await command("Memory.getDOMCounters");
    const { memory } = app.getAppMetrics().find(p => p.pid === wc.getOSProcessId());
    const engines = await run(`Object.fromEntries(Object.entries(playerRefs).map(
      ([kind, refs]) => [kind, {created:refs.length, live:refs.filter(ref=>ref.deref()).length}]))`);
    console.log("MEMORY " + JSON.stringify({
      round, heapKiB: Math.round(usedSize / 1024), privateKiB: memory.privateBytes,
      jsEventListeners, nodes, engines,
    }));
    return engines;
  }
  try {
    wc.debugger.attach("1.3");
    const cycle = async () => {
      for (const id of ["offlineDemo", "offlineHls", "offlineDash"])
        await run(`(${play})("${id}")`);
    };
    await cycle(); // warm up libraries, UI and decoders
    await measure(0);
    let engines;
    for (let i = 1; i <= rounds; i++) {
      await cycle();
      if (i % Math.min(rounds / 2, 12) === 0) engines = await measure(i);
    }
    // Test resume and the auxiliary seek decoder independently of heap measurements.
    await run(`(async () => {
      const byId = id => document.getElementById(id);
      const video = byId("video");
      byId("offlineDemo").click();
      byId("resume").click();
      byId("resume").click();
      for (let i=0; i<200 && (video.paused || video.currentTime < 1); i++)
        await new Promise(resolve => setTimeout(resolve, 25));
      if (video.paused || video.currentTime < 1) throw Error("Resume did not start");
      video.pause();
      const seek = byId("playerSeek");
      const rect = seek.getBoundingClientRect();
      seek.dispatchEvent(new PointerEvent("pointermove", {clientX:rect.left + rect.width/2}));
      for (let i=0; i<200 && byId("seekCanvas").hidden; i++)
        await new Promise(resolve => setTimeout(resolve, 25));
      if (byId("seekCanvas").hidden) throw Error("Preview did not decode");
      byId("back").click();
      if (!${baseline} && !byId("seekPreview").hidden) throw Error("Preview survived close");
    })()`);
    const pending = await run(`(() => {
      const byId = id => document.getElementById(id);
      const v = byId("video");
      let listeners = 0;
      for (const method of ["addEventListener", "removeEventListener"]) {
        v[method] = function(type, ...args) {
          if (type === "loadedmetadata") listeners += method === "addEventListener" ? 1 : -1;
          return EventTarget.prototype[method].call(this, type, ...args);
        };
      }
      byId("offlineDemo").click();
      for (let n = 0; n < 10; n++) byId("resume").click();
      byId("back").click();
      delete v.addEventListener;
      delete v.removeEventListener;
      return listeners;
    })()`);
    console.log("Pending metadata listeners after immediate close:", pending);
    for (const engine of Object.values(engines)) {
      assert.equal(engine.created, rounds + 1);
      if (!baseline) assert.equal(engine.live, 0);
    }
    if (!baseline) assert.equal(pending, 0);
    wc.debugger.detach();
    clearTimeout(watchdog);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
};
require("../electron/main.cjs");
