const test = require("node:test"),
  assert = require("node:assert/strict"),
  os = require("node:os"),
  path = require("node:path");
const {
  room,
  addresses,
  parseRange,
  isPrivate,
} = require("../electron/room.cjs");

test("room keeps localhost available when network adapters cannot be read", () => {
  const original = os.networkInterfaces;
  os.networkInterfaces = () => {
    throw Object.assign(Error("adapter enumeration unavailable"), {
      code: "ERR_SYSTEM_ERROR",
    });
  };
  try {
    assert.deepEqual(addresses(), ["127.0.0.1"]);
  } finally {
    os.networkInterfaces = original;
  }
});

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

test("Wi-Fi playback permission can change in place only via desktop IPC", async (t) => {
  const commands = [];
  const r = room({
    mobile: path.join(__dirname, "../mobile"),
    send: (m) => commands.push(m),
    ask: async () => ({}),
  });
  t.after(r.stop);
  const { url } = await r.invoke("start", { host: "127.0.0.1" });
  const [base, token] = url.split("#"),
    headers = { Authorization: "Bearer " + token };
  const read = async () =>
    (await (await fetch(base + "sync", { headers })).json()).control;
  const post = async (cmd) =>
    (
      await fetch(base + "cmd", {
        method: "POST",
        headers,
        body: JSON.stringify({ cmd, control: true }),
      })
    ).status;
  assert.equal(await post("control"), 403);
  assert.equal(await read(), false);
  assert.equal(await r.invoke("control", 1), false);
  assert.equal(await r.invoke("control", true), true);
  assert.equal(await read(), true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(await post("pause"), 204);
  assert.equal(await r.invoke("control", false), true);
  assert.equal(await read(), false);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(await post("play"), 403);
  assert.deepEqual(commands, [{ cmd: "pause" }]);
});

test("Wi-Fi seeking follows current permissions and media, and excludes private audio metadata", async (t) => {
  const sent = [];
  const r = room({
    mobile: path.join(__dirname, "../mobile"),
    send: (m) => sent.push(m),
    ask: async () => ({}),
  });
  t.after(r.stop);
  const { url } = await r.invoke("start", { host: "127.0.0.1" });
  const [base, token] = url.split("#"),
    headers = { Authorization: "Bearer " + token };
  await r.invoke("state", {
    media: 998,
    duration: 60,
    track: 0,
    tracks: ["a", "b"],
  });
  const sync = await (await fetch(base + "sync", { headers })).json();
  assert.equal(sync.duration, 60);
  assert.equal(sync.tracks, undefined);
  async function send(media, time) {
    await new Promise((resolve) => setTimeout(resolve, 190));
    return (
      await fetch(base + "cmd", {
        method: "POST",
        headers,
        body: JSON.stringify({ cmd: "seek", media, time }),
      })
    ).status;
  }
  assert.equal(await send(998, 20), 403);
  await r.invoke("control", true);
  assert.equal(await send(998, 61), 403);
  assert.equal(await send(997, 30), 403);
  assert.equal(await send(998, 15), 204);
  assert.deepEqual(sent, [{ cmd: "seek", media: 998, time: 15 }]);
});
