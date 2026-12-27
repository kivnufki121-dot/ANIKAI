"use strict";
// Exercise the real preload bridge and native downloader with inert test bytes.
const { app } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
if (!process.argv.includes("--smoke-test")) throw Error("Isolated profile required");
app.on("browser-window-created", (_, win) => win.hide());
const guard = setTimeout(() => app.exit(1), 30000);
const bytes = Buffer.from("ANIKAI synthetic update fixture");
const name = "ANIKAI-8.5.5-Offline-Setup-x64.exe";
const sha256 = createHash("sha256").update(bytes).digest("hex");
const url = "https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.5/" + name;
const updates = require("../electron/update-check.cjs");
const releases = require("../electron/releases.cjs");
const check = updates.createUpdateCheck, manager = releases.releaseManager;
updates.createUpdateCheck = () => check("8.5.4", async () => Response.json([{
  tag_name: "v8.5.5",
  assets: [{ name, digest: "sha256:" + sha256, state: "uploaded",
    browser_download_url: url, size: bytes.length }],
}]));
let shown, requests = 0;
releases.releaseManager = options => manager({
  ...options,
  app: { getPath: () => app.getPath("userData") },
  shell: { showItemInFolder(file) { shown = file; } },
  dialog: { showOpenDialog: async () => ({ filePaths: [shown] }) },
  fetcher: async link => {
    assert.equal(link, url);
    requests++;
    return new Response(bytes);
  },
});
require("../electron/catalog.cjs").catalog = async () => [];
require("../electron/libria.cjs").createLibria = () => ({
  catalog: async () => ({ list: [], hasMore: false }),
});
require("../electron/schedule.cjs").createCalendar = () => async () => ({ items: [] });
require("../electron/smoke.cjs").smoke = async win => {
  try {
    const result = await win.webContents.executeJavaScript(`(async () => {
      const byId = id => document.getElementById(id);
      byId("settingsOpen").click();
      byId("jumpUpdates").click();
      await byId("updateCheck").onclick();
      if (byId("updatePackage").hidden) throw Error(byId("updateStatus").textContent);
      await byId("updateDownload").onclick();
      const downloaded = byId("updateResult").textContent;
      await byId("updateDownload").onclick();
      await byId("updateVerify").onclick();
      return {downloaded, verified:byId("updateResult").textContent, hash:byId("updateHash").textContent};
    })()`, true);
    assert.equal(requests, 1);
    assert.equal(path.basename(shown), name);
    assert.deepEqual(fs.readFileSync(shown), bytes);
    assert.equal(result.hash, sha256);
    assert.match(result.downloaded, /SHA-256 совпадает/);
    assert.match(result.verified, /SHA-256 совпадает/);
    console.log("PASS update discovery, download, reveal and manual verification over IPC");
    clearTimeout(guard);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
};
require("../electron/main.cjs");
