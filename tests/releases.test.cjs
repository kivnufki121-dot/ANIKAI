const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { createHash } = require("node:crypto");
const { checksum, versions } = require("../electron/releases.cjs"),
  { packet } = require("../electron/presence.cjs");
test("release picker separates stable, test and unpublished versions", () => {
  const data = ["v7.0.0-rc.1", "v7.0.0", "v6.0.0", "../x"].map((tagName) => ({
    tagName,
  }));
  data.push({ tagName: "v8.0.0", isDraft: true });
  assert.deepEqual(
    versions(data, "7.0.0", false).map((r) => r.change),
    [0, -1],
  );
  assert.equal(versions(data, "6.0.0", true).length, 3);
});
test("exact filename and digest required before showing installer", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ani-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "test.exe");
  fs.writeFileSync(file, "test");
  const manifest =
    createHash("sha256").update("test").digest("hex") + " *test.exe\r\n";
  await checksum(file, manifest);
  await assert.rejects(
    checksum(file, manifest.replace("test.exe", "test1.exe")),
  );
  fs.writeFileSync(file, "corrupt");
  await assert.rejects(checksum(file, manifest));
});
test("Discord IPC packet byte length includes UTF-8", () => {
  const p = packet(1, { name: "Пример" });
  assert.equal(p.readUInt32LE(4), p.length - 8);
});
