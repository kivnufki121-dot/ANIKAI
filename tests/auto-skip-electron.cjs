"use strict";
// Exercise marked segments in the packaged Electron player with a real video.
const { app } = require("electron");
const assert = require("node:assert/strict");
if (!process.argv.includes("--smoke-test")) throw Error("Isolated profile required");
app.on("browser-window-created", (_, win) => win.hide());
const guard = setTimeout(() => app.exit(1), 30000);
require("../electron/catalog.cjs").catalog = async () => [];
require("../electron/libria.cjs").createLibria = () => ({
  catalog: async () => ({ list: [], hasMore: false }),
});

const assets = require("../electron/static.cjs");
const serve = assets.staticHandler;
assets.staticHandler = (root) => {
  const handle = serve(root);
  return async (request) => {
    const response = await handle(request);
    if (new URL(request.url).pathname !== "/controller.js") return response;
    const source = (await response.text()).replace(
      'id: "demo-local",\n        name: "Офлайн-тест · цветные полосы и звук",\n        url: "./test-video.webm",\n        type: "file",',
      'id: "demo-local",\n        name: "Офлайн-тест · цветные полосы и звук",\n        url: "./test-video.webm",\n        type: "file",\n        opening: { start: 0, stop: 1 },\n        ending: { start: 3, stop: 4 },',
    );
    return new Response(source, {
      headers: { "Content-Type": "text/javascript; charset=utf-8" },
    });
  };
};

require("../electron/smoke.cjs").smoke = async (win) => {
  try {
    const result = await win.webContents.executeJavaScript(`(async () => {
      const byId = id => document.getElementById(id);
      const change = (id, value) => {
        const field = byId(id);
        field.checked = value;
        field.dispatchEvent(new Event("change", {bubbles:true}));
      };
      const waitReady = async () => {
        for (let i=0; i<200 && byId("video").readyState<2; i++)
          await new Promise(resolve => setTimeout(resolve, 25));
        if (byId("video").readyState<2) throw Error("Video did not decode");
      };
      const video = byId("video");
      video.muted = true;
      change("autoSkip", true);
      change("autoSkipEnding", false);
      byId("offlineDemo").click();
      await waitReady();
      await video.play();
      video.currentTime = 0.25;
      video.dispatchEvent(new Event("timeupdate"));
      const opening = video.currentTime;
      video.currentTime = 0.25;
      video.dispatchEvent(new Event("seeking"));
      video.dispatchEvent(new Event("timeupdate"));
      const rewind = video.currentTime;
      video.currentTime = 3.25;
      video.dispatchEvent(new Event("timeupdate"));
      const endingDisabled = video.currentTime;
      change("autoSkip", false);
      change("autoSkipEnding", true);
      video.currentTime = 3.25;
      video.dispatchEvent(new Event("timeupdate"));
      const ending = video.currentTime;
      video.pause();
      byId("offlineHls").click();
      video.currentTime = 0.25;
      video.dispatchEvent(new Event("timeupdate"));
      return {opening, rewind, endingDisabled, ending, plain:video.currentTime,
        hidden:byId("skipSegment").hidden};
    })()`, true);
    assert.ok(result.opening >= 1, JSON.stringify(result));
    assert.ok(result.rewind < 0.5, JSON.stringify(result));
    assert.ok(result.endingDisabled < 3.5, JSON.stringify(result));
    assert.ok(result.ending >= 4, JSON.stringify(result));
    assert.ok(result.plain < 0.5 && result.hidden, JSON.stringify(result));
    console.log("PASS marked opening/ending settings, manual rewind and unmarked source");
    clearTimeout(guard);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
};
require("../electron/main.cjs");
