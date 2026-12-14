const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { Readable } = require("node:stream");
const { transfer, createQueue } = require("../electron/downloads.cjs");
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ani-d-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return path.join(root, "test.part");
}
function request(data, h = {}, code = 200) {
  return async () =>
    Object.assign(Readable.from([Buffer.from(data)]), {
      headers: {
        "content-length": Buffer.byteLength(data),
        etag: '"v1"',
        ...h,
      },
      statusCode: code,
    });
}
test("download resumes with a matching ETag and validated range", async (t) => {
  const p = setup(t),
    j = { tag: '"v1"', total: 12 };
  fs.writeFileSync(p, "0000ftyp");
  const ctl = new AbortController();
  await assert.rejects(
    transfer(
      j,
      p,
      ctl.signal,
      request("ABCD", { "content-range": "bytes 8-11/12", etag: '"v2"' }, 206),
    ),
  );
  await transfer(
    j,
    p,
    ctl.signal,
    request("ABCD", { "content-range": "bytes 8-11/12" }, 206),
  );
  assert.equal(fs.readFileSync(p, "utf8"), "0000ftypABCD");
  await assert.rejects(
    transfer(j, p, ctl.signal, request("<html>error</html>")),
  );
});
test("download queue refuses nonpublic and nonvideo links", (t) => {
  const root = path.dirname(setup(t)),
    q = createQueue(root, {});
  for (const url of [
    "https://localhost/a.mp4",
    "http://example.org/a.mp4",
    "https://example.org/x.exe",
    "https://example.org/a.m3u8",
  ])
    assert.throws(() => q.enqueue(root, [{ url, key: "test:1" }]));
  assert.deepEqual(q.list(), []);
});
test("recognizes missing episodes and rejects ambiguous names", async () => {
  const { detectEpisodes } = await import("../src/downloads.mjs");
  const files = (...names) => names.map((name) => ({ name }));
  assert.deepEqual(
    detectEpisodes(files("S01E01.webm", "Серия 3 [1080p].mp4", "04.mp4")),
    [1, 3, 4],
  );
  assert.equal(detectEpisodes(files("01.mp4", "01.webm")), null);
  assert.equal(detectEpisodes(files("Show 1080p.mp4")), null);
});
