const test = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { room, parseRange, isPrivate } = require("../electron/room.cjs");
test("room accepts only paired clients and streams the single approved video with byte ranges", async (t) => {
  const commands = [],
    r = room({
      mobile: path.join(__dirname, "../mobile"),
      send: (m) => commands.push(m),
      ask: async () => ({
        file: path.join(__dirname, "../public/test-video.webm"),
      }),
    });
  t.after(r.stop);
  await assert.rejects(r.invoke("start", { host: "0.0.0.0" }));
  const { url, qr } = await r.invoke("start", {
    host: "127.0.0.1",
    control: true,
  });
  assert.match(qr, /^data:image/);
  const [base, token] = url.split("#"),
    headers = { Authorization: "Bearer " + token };
  assert.equal((await fetch(base + "sync")).status, 403);
  assert.equal((await fetch(base + "media")).status, 403);
  assert.equal(
    (
      await fetch(base + "sync", {
        headers: { ...headers, origin: "https://other.invalid" },
      })
    ).status,
    403,
  );
  await r.invoke("state", { title: "Тайтл", time: 5 });
  const state = await fetch(base + "sync", { headers });
  assert.equal((await state.json()).time, 5);
  const cookie = state.headers.get("set-cookie").split(";")[0];
  const video = await fetch(base + "media", {
    headers: { cookie, Range: "bytes=0-9" },
  });
  assert.equal(video.status, 206);
  assert.equal((await video.arrayBuffer()).byteLength, 10);
  assert.equal(
    (
      await fetch(base + "cmd", {
        method: "POST",
        headers,
        body: JSON.stringify({ cmd: "pause" }),
      })
    ).status,
    204,
  );
  assert.equal(commands[0].cmd, "pause");
  assert.equal((await fetch(base + "other", { headers })).status, 404);
  await r.invoke("end");
  assert.equal(await r.invoke("info"), null);
});
test("local room rejects invalid ranges and public interfaces", () => {
  assert.equal(parseRange("bytes=10-4", 90), null);
  assert.equal(parseRange("bytes=20-", 10), null);
  assert.deepEqual(parseRange("bytes=0-900", 12), [0, 11]);
  assert.equal(isPrivate("172.15.0.1"), false);
  assert.equal(isPrivate("192.168.10.1"), true);
});
