const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { localVideo } = require("../electron/local-video.cjs");

function fixture(t, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-video-"));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true, maxRetries: 3 }));
  const file = path.join(dir, "Фильм.MKV");
  fs.writeFileSync(file, data);
  return (range, method = "GET") => localVideo(new Request("anikai-media://abcd/video", {
    method, headers: range ? { range } : {},
  }), file);
}

test("registered video includes byte ranges and correct seek response headers", async t => {
  const get = fixture(t, "0123456789");
  const head = await get(null, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(head.headers.get("content-type"), "video/x-matroska");
  assert.equal(head.headers.get("access-control-allow-origin"), "anikai-app://app");
  for (const [range, slice, bytes] of [
    ["bytes=1-3", "123", "1-3"],
    ["bytes=8-", "89", "8-9"],
    ["bytes=-4", "6789", "6-9"],
    ["bytes=3-20", "3456789", "3-9"],
  ]) {
    const response = await get(range);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-range"), "bytes " + bytes + "/10");
    assert.equal(response.headers.get("content-length"), String(slice.length));
    assert.equal(await response.text(), slice);
  }
  const invalid = await get("bytes=10-");
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), "bytes */10");
  assert.equal(await (await get()).text(), "0123456789");
});

test("stop a large stream mid-read and reopen it at a different offset", async t => {
  const get = fixture(t, Buffer.alloc(1024 * 1024, 42));
  const reader = (await get()).body.getReader();
  const chunk = await reader.read();
  assert.ok(chunk.value.byteLength < 1024 * 1024);
  await reader.cancel();
  assert.equal((await (await get("bytes=500000-500099")).arrayBuffer()).byteLength, 100);
});
