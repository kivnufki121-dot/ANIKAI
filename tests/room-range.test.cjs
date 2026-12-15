const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { room, parseRange } = require("../electron/room.cjs");

test("range parser handles suffix, open ended, empty, unsafe and multiple ranges", () => {
  assert.deepEqual(parseRange("bytes=-3", 10), [7, 9]);
  assert.deepEqual(parseRange("bytes=-100", 10), [0, 9]);
  assert.deepEqual(parseRange("bytes=4-", 10), [4, 9]);
  assert.deepEqual(parseRange(undefined, 0), [0, -1]);
  for (const raw of ["bytes=-0", "bytes=-", "bytes=10-", "bytes=4-2",
    "bytes=0-999999999999999999999", "bytes=0-1,4-5"])
    assert.equal(parseRange(raw, 10), null);
  assert.equal(parseRange("bytes=0-", 0), null);
});

for (const content of ["0123456789", ""]) test("HTTP range response, size " + content.length, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-range-"));
  const file = path.join(dir, "sample.webm");
  fs.writeFileSync(file, content);
  const r = room({ mobile: path.join(__dirname, "../mobile"), ask: async () => ({ file }), send: () => {} });
  t.after(() => { r.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const { url } = await r.invoke("start", { host: "127.0.0.1" });
  const [base, token] = url.split("#");
  const state = await fetch(base + "sync", { headers: { authorization: "Bearer " + token } });
  const cookie = state.headers.get("set-cookie").split(";")[0];
  const get = (range, method = "GET") => fetch(base + "media", {
    method, headers: { cookie, ...(range ? { range } : {}) }
  });
  let res = await get();
  assert.equal(res.status, 200);
  assert.equal(await res.text(), content);
  res = await get("bytes=20-");
  assert.equal(res.status, 416);
  assert.equal(res.headers.get("content-range"), "bytes */" + content.length);
  if (content) {
    res = await get("bytes=-3");
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 7-9/10");
    assert.equal(await res.text(), "789");
    res = await get("bytes=-3", "HEAD");
    assert.equal(res.headers.get("content-length"), "3");
    assert.equal(await res.text(), "");
  } else {
    res = await get("bytes=0-");
    assert.equal(res.status, 416);
  }
});
