const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { createUpdateCheck, installation, official } = require("../electron/update-check.cjs");
const { releaseManager } = require("../electron/releases.cjs");

const root = "https://github.com/" + official + "/releases";
const tag = "v8.5.5";
const clip = Buffer.from("synthetic package, never executed");
const digest = createHash("sha256").update(clip).digest("hex");
const names = {
  offline: "ANIKAI-8.5.5-Offline-Setup-x64.exe",
  portable: "ANIKAI-Portable-8.5.5.exe",
  setup: "ANIKAI-Setup-8.5.5.exe",
};
function release() {
  return {
    tag_name: tag,
    assets: Object.values(names).map(name => ({
      name, state: "uploaded", size: clip.length, digest: "sha256:" + digest,
      browser_download_url: root + "/download/" + tag + "/" + name,
    })),
  };
}
const discovery = (kind = "offline", data = release()) =>
  createUpdateCheck("8.5.4", async () => Response.json([data]), kind);

for (const [options, kind] of [
  [{ executable: "electron.exe" }, "offline"],
  [{ executable: "ANIKAI.exe" }, "setup"],
  [{ executable: "ANIKAI.exe", portableFile: "app.exe" }, "portable"],
  [{ folder: true, executable: "electron.exe" }, "folder"],
]) test("official channel selects " + kind + " package", async () => {
  assert.equal(installation(options), kind);
  const check = discovery(kind);
  const result = await check.check("");
  assert.equal(result.official, true);
  assert.equal(result.available.file.name, names[kind] || names.offline);
  assert.equal(check.file(tag).sha256, digest);
  assert.throws(() => check.file("v9.0.0"));
  const custom = await check.check("owner/ANIKAI");
  assert.equal(custom.available.file, undefined);
  assert.throws(() => check.file(tag));
});

test("a missing or inconsistent package leaves only the release page", async () => {
  for (const change of [
    { state: "new" }, { browser_download_url: "https://example.org/setup.exe" },
    { digest: undefined }, { digest: "sha256:123" }, { size: 0 }, { name: "unrelated.exe" },
  ]) {
    const data = release();
    Object.assign(data.assets[0], change);
    const check = discovery("offline", data);
    assert.equal((await check.check()).available.file, null);
    assert.throws(() => check.file(tag));
  }
});

test("a slow prior check cannot replace the selected channel", async () => {
  const delayed = Promise.withResolvers();
  const check = createUpdateCheck("8.5.4", url => url.includes(official)
    ? delayed.promise : Response.json([]));
  const slow = check.check("");
  await check.check("other/project");
  delayed.resolve(Response.json([release()]));
  await slow;
  assert.throws(() => check.file(tag));
  assert.throws(() => check.open(root + "/tag/" + tag, () => {}));
});

test("public stable fallback uses the exact checksum manifest and tag", async () => {
  for (const kind of Object.keys(names)) {
    const file = names[kind];
    const manifest = kind === "offline" ? "SHA256SUMS.txt" : "SHA256-Extras.txt";
    const check = createUpdateCheck("8.5.4", async (url, opts) => {
      if (url.startsWith("https://api.github.com/")) return new Response(null, {status:403});
      if (url === root + "/latest") return Response.redirect(root + "/tag/" + tag, 302);
      if (url === root + "/download/" + tag + "/" + manifest)
        return new Response(digest + "  " + file + "\r\n");
      assert.equal(opts.method, "HEAD");
      assert.equal(url, root + "/download/" + tag + "/" + file);
      return new Response(null, {headers: {"content-length": String(clip.length)}});
    }, kind);
    assert.equal((await check.check()).available.file.sha256, digest);
  }
});

async function fixture(t, fetcher) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const shown = [];
  const updater = discovery();
  await updater.check();
  const manager = releaseManager({
    updater, fetcher, app: { getPath: () => dir }, window: () => null,
    shell: { showItemInFolder: file => shown.push(file) },
    dialog: { showOpenDialog: async () => ({ filePaths: shown }) },
  });
  return { manager, shown, dir };
}
test("only verified bytes are exposed, separately selected files are never deleted", async t => {
  const { manager, shown } = await fixture(t, async url => {
    assert.equal(url, root + "/download/" + tag + "/" + names.offline);
    return new Response(clip);
  });
  assert.equal(await manager("download", tag), "downloaded");
  assert.equal(path.basename(shown[0]), names.offline);
  assert.deepEqual(fs.readFileSync(shown[0]), clip);
  assert.equal(await manager("verify", tag), "verified");
  assert.equal(await manager("reveal", tag), "downloaded");
  assert.equal(shown[0], shown[1]);
  fs.writeFileSync(shown[0], Buffer.alloc(clip.length));
  assert.equal(await manager("verify", tag), "mismatch");
  assert.equal(await manager("reveal", tag), "mismatch");
  assert.equal(shown.length, 2);
  assert.equal(fs.existsSync(shown[0]), true);
});
test("truncated, oversized or corrupted downloads are removed", async t => {
  for (const bytes of [clip.subarray(1), Buffer.alloc(clip.length + 1), Buffer.alloc(clip.length)]) {
    const { manager, dir, shown } = await fixture(t, async () => new Response(bytes));
    assert.equal(await manager("download", tag), "mismatch");
    assert.deepEqual(shown, []);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});
test("stopping a transfer clears the busy state and temporary file", async t => {
  const started = Promise.withResolvers();
  const { manager, dir } = await fixture(t, async (_, { signal }) => {
    started.resolve();
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const active = manager("download", tag);
  await started.promise;
  await assert.rejects(manager("download", tag), /UPDATE_BUSY/);
  await manager("cancel");
  assert.equal(await active, "cancelled");
  assert.equal(await manager("progress"), null);
  assert.deepEqual(fs.readdirSync(dir), []);
});
