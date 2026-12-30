const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { inviteRoom } = require("../electron/internet.cjs");
const { readOrigin } = require("../electron/tunnel.cjs");
function setup(t, overrides = {}) {
  const events = [];
  const room = inviteRoom({
    mobile: path.join(__dirname, "../mobile"),
    ask: async () => true,
    send: (m) => events.push(m),
    tunnel: async (port) => "http://127.0.0.1:" + port,
    ...overrides,
  });
  t.after(() => room.stop());
  return { room, events };
}
async function start(t, opts = {}, overrides = {}) {
  const { room, events } = setup(t, overrides);
  const info = await room.invoke("start", {
    internet: true,
    live: true,
    ...opts,
  });
  const [base, token] = info.url.split("#");
  const post = (key, cmd, data = {}, headers = {}) =>
    fetch(base + "room", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
        ...headers,
      },
      body: JSON.stringify({ cmd, ...data }),
    });
  async function join(name) {
    const res = await post(token, "join", { name });
    assert.equal(res.status, 200);
    const { key } = await res.json();
    const { id } = (await room.invoke("info")).list.find(
      (p) => p.name === name,
    );
    assert.notEqual(key, id);
    return { key, id };
  }
  return { room, events, base, token, post, join };
}
test("internet room exposes only guest pages, accepts no foreign origin or unauthorized call", async (t) => {
  const { base, post, token } = await start(t);
  for (const entry of [
    "",
    "guest.js",
    "guest.css",
    "playback.js",
    "icon.svg",
  ]) {
    const res = await fetch(base + entry);
    assert.equal(res.status, 200);
    assert.match(
      res.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
    assert.equal((await res.text()).includes(token), false);
  }
  for (const entry of [
    "media",
    "room",
    "index.html",
    "%2e%2e/electron/main.cjs",
    "guest.js?test",
  ]) {
    assert.equal((await fetch(base + entry)).status, 404);
  }
  for (const key of ["", "invalid", token])
    assert.equal((await post(key, "poll")).status, 403);
  assert.equal(
    (
      await post(
        token,
        "join",
        { name: "Mi" },
        { origin: "https://other.invalid" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await post(
        token,
        "join",
        { name: "Mi" },
        { "Content-Type": "text/plain" },
      )
    ).status,
    415,
  );
  assert.equal(
    (await post(token, "join", { name: "x".repeat(78000) })).status,
    413,
  );
  assert.equal((await post(token, "join", { name: "Ведущий" })).status, 400);
});
test("internet invitation never grants playback, chat, peer credentials or host privileges before admission", async (t) => {
  const { room, events, token, post, join } = await start(t);
  await room.invoke("say", "Секрет");
  await room.invoke("state", {
    title: "Эпизод",
    time: 19,
    speed: 1,
    paused: false,
  });
  const a = await join("Лея");
  assert.equal((await post(token, "join", { name: "лея" })).status, 409);
  assert.equal((await post(a.id, "poll")).status, 403);
  assert.deepEqual(await (await post(a.key, "poll")).json(), { pending: true });
  for (const cmd of ["chat", "admit", "pause", "ice", "answer", "retry", "end"])
    assert.equal((await post(a.key, cmd)).status, 403);
  assert.equal(
    await room.invoke("offer", {
      id: a.id,
      rev: 1,
      value: { type: "offer", sdp: "v=0" },
    }),
    false,
  );
  await room.invoke("remove", { id: a.id });
  assert.equal((await post(a.key, "poll")).status, 403);
  const b = await join("Мира");
  await room.invoke("admit", b);
  const data = await (await post(b.key, "poll")).json();
  assert.equal(data.chat[0].text, "Секрет");
  assert.equal(data.view.time, 19);
  assert.equal(data.control, false);
  assert.equal((await post(b.key, "pause")).status, 403);
  assert.equal((await post(b.key, "chat", { text: "Привет" })).status, 204);
  assert.equal(events.at(-1).chat.at(-1).name, "Мира");
  assert.equal(
    events.some((e) => e.cmd === "pause"),
    false,
  );
  await room.invoke("remove", b);
  assert.equal((await post(b.key, "poll")).status, 403);
});
test("internet signaling isolates offers, rejects old answers, limits viewers and revokes sessions", async (t) => {
  const { room, events, post, join } = await start(t, { control: true });
  const peers = [];
  for (let i = 1; i <= 5; i++) {
    const p = await join("Зритель " + i);
    peers.push(p);
    if (i <= 4) await room.invoke("admit", p);
    else await assert.rejects(room.invoke("admit", p), /четыре/);
  }
  const [a, b] = peers;
  const offer = { type: "offer", sdp: "v=0\r\n" };
  assert.equal(
    await room.invoke("offer", { id: a.id, rev: 2, value: offer }),
    true,
  );
  assert.equal(
    await room.invoke("ice", {
      id: a.id,
      rev: 2,
      value: { candidate: "candidate:1", sdpMLineIndex: 0 },
    }),
    true,
  );
  const state = await (await post(a.key, "poll")).json();
  assert.equal(state.count, 4);
  assert.equal(state.signal.candidates.length, 1);
  assert.deepEqual(state.signal.offer, offer);
  assert.equal((await (await post(b.key, "poll")).json()).signal, null);
  assert.equal((await post(a.key, "admit", { id: b.id, rev: 2 })).status, 400);
  const value = { type: "answer", sdp: "v=0\r\n" };
  assert.equal((await post(a.key, "answer", { rev: 1, value })).status, 409);
  assert.equal((await post(a.key, "answer", { rev: 2, value })).status, 204);
  assert.equal(events.at(-1).id, a.id);
  assert.equal((await post(a.key, "answer", { rev: 2, value })).status, 400);
  assert.equal((await post(a.key, "pause")).status, 204);
  assert.deepEqual(events.at(-1), { cmd: "pause" });
  assert.equal((await post(a.key, "leave")).status, 204);
  assert.equal((await post(a.key, "poll")).status, 403);
  assert.equal(await room.invoke("admit", peers[4]), true);
});
test("copy sync refuses WebRTC and disconnects stale guests", async (t) => {
  let now = Date.now();
  const { room, post, join } = await start(
    t,
    { live: false },
    { clock: () => now },
  );
  const a = await join("А");
  await room.invoke("admit", a);
  assert.equal((await post(a.key, "retry")).status, 403);
  assert.equal(
    await room.invoke("offer", {
      id: a.id,
      rev: 2,
      value: { type: "offer", sdp: "v=0" },
    }),
    false,
  );
  now += 46000;
  assert.equal((await post(a.key, "poll")).status, 403);
});
test("no connection without consent, failed or interrupted tunnel closes the room", async (t) => {
  const denied = setup(t, {
    ask: async () => false,
    tunnel: async () => assert.fail(),
  });
  assert.equal(await denied.room.invoke("start", {}), null);
  assert.equal(denied.room.busy(), false);
  const failed = setup(t, {
    tunnel: async () => {
      throw Error("offline");
    },
  });
  await assert.rejects(failed.room.invoke("start", {}), /offline/);
  assert.equal(failed.room.busy(), false);
  let drop, signal;
  const active = await start(
    t,
    {},
    {
      tunnel: async (port, s, cb) => {
        drop = cb;
        signal = s;
        return "http://127.0.0.1:" + port;
      },
    },
  );
  drop();
  assert.ok(signal.aborted);
  assert.equal(active.room.busy(), false);
  assert.equal(active.events.at(-1).cmd, "ended");
});
test("room times out, closes local listener and signals disconnection", async (t) => {
  const { room, events, base } = await start(t, {}, { expires: 40 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await room.invoke("info"), null);
  assert.equal(events.at(-1).cmd, "ended");
  await assert.rejects(fetch(base));
});
test("only temporary HTTPS origins from trycloudflare are recognized", () => {
  assert.equal(
    readOrigin("| https://test-room.trycloudflare.com |"),
    "https://test-room.trycloudflare.com",
  );
  for (const s of [
    "http://test-room.trycloudflare.com",
    "https://test-room.trycloudflare.com.other.invalid",
    "https://x.invalid",
    "https://test-room.trycloudflare.com/foo",
  ])
    assert.equal(readOrigin(s), null);
});
test("invite waits for a new DNS record, tolerates resolver failure and respects cancellation", async () => {
  const { waitForName } = require("../electron/tunnel.cjs");
  const origin = "https://temporary-room.trycloudflare.com",
    controller = new AbortController();
  let count = 0;
  const hosts = [];
  await waitForName(
    origin,
    controller.signal,
    async (host) => {
      hosts.push(host);
      if (++count < 3) throw new Error("not yet");
      return { address: "127.0.0.1" };
    },
    2,
  );
  assert.equal(count, 3);
  assert.deepEqual(hosts, Array(3).fill("temporary-room.trycloudflare.com"));
  count = 0;
  await waitForName(
    origin,
    controller.signal,
    async () => {
      count++;
      throw Error("offline");
    },
    2,
  );
  assert.equal(count, 6);
  controller.abort();
  await waitForName(origin, controller.signal, async () => count++, 2);
  assert.equal(count, 6);
});

test("only the host can grant and revoke control in a running Internet room", async (t) => {
  const { room, post, join, events } = await start(t);
  const a = await join("Зритель");
  await room.invoke("admit", a);
  const read = async () => (await (await post(a.key, "poll")).json()).control;
  assert.equal(await read(), false);
  assert.notEqual(
    (await post(a.key, "control", { control: true })).status,
    204,
  );
  assert.equal(await room.invoke("control", "true"), false);
  assert.equal((await post(a.key, "pause")).status, 403);
  assert.equal(await room.invoke("control", true), true);
  assert.equal(await read(), true);
  assert.equal((await post(a.key, "chat", { text: "Подождите" })).status, 204);
  assert.equal((await post(a.key, "pause")).status, 204);
  assert.equal(await room.invoke("control", false), true);
  assert.equal((await room.invoke("info")).control, false);
  assert.equal(await read(), false);
  assert.equal((await post(a.key, "play")).status, 403);
  assert.equal(events.at(-1).cmd, "pause");
});

test("broadcast guests switch only safe audio indices with separate opt-in, revocation and media revision", async (t) => {
  let now = 500000;
  const { room, join, events, post } = await start(t, {}, { clock: () => now });
  const guest = await join("Лена");
  const source = {
    media: 110,
    duration: 1350.5,
    time: 14,
    paused: true,
    tracks: ["AniDub", "/home/name/demo.m4a", "https://private.invalid/key"],
    track: 0,
  };
  await room.invoke("state", source);
  const voice = (track = 1, media = 110) =>
    post(guest.key, "voice", { track, media, url: "ignore" });
  const seek = (time, media = 110) => post(guest.key, "seek", { time, media });
  const read = async () => (await (await post(guest.key, "poll")).json()).view;
  assert.equal(await read(), undefined);
  assert.equal((await voice()).status, 403);
  await room.invoke("admit", guest);
  now += 310;
  const view = await read();
  assert.equal(view.age, 310);
  assert.deepEqual(view.tracks, ["AniDub", "Дорожка 2", "Дорожка 3"]);
  assert.equal(view.voiceControl, false);
  assert.equal((await voice()).status, 403);
  assert.equal(await room.invoke("voiceControl", 1), false);
  assert.equal(await room.invoke("voiceControl", true), true);
  assert.equal((await read()).voiceControl, true);
  assert.equal((await seek(12)).status, 403);
  for (const n of ["1", -1, 3, 0.5, null])
    assert.equal((await voice(n)).status, 403);
  assert.equal((await voice()).status, 204);
  assert.deepEqual(events.at(-1), { cmd: "voice", track: 1, media: 110 });
  assert.equal((await voice(2)).status, 429);
  now += 1000;
  await room.invoke("voiceControl", false);
  await room.invoke("control", true);
  assert.equal((await voice()).status, 403);
  for (const time of [-1, 1351, "12", null])
    assert.equal((await seek(time)).status, 403);
  assert.equal((await seek(252.5)).status, 204);
  assert.deepEqual(events.at(-1), { cmd: "seek", time: 252.5, media: 110 });
  now += 1000;
  await room.invoke("voiceControl", true);
  await room.invoke("state", { ...source, media: 111 });
  assert.equal((await seek(34)).status, 403);
  assert.equal((await voice()).status, 403);
  assert.equal((await voice(2, 111)).status, 204);
});
test("rooms with private copies never expose or accept the host's track list", async (t) => {
  const { room, join, post } = await start(t, { live: false, control: true });
  const guest = await join("Зритель");
  await room.invoke("admit", guest);
  await room.invoke("state", {
    media: 1,
    duration: Infinity,
    tracks: ["AniStar", "AniDub"],
    track: 1,
  });
  assert.equal(await room.invoke("voiceControl", true), false);
  const { view } = await (await post(guest.key, "poll")).json();
  assert.equal(view.tracks, undefined);
  assert.equal(view.duration, 0);
  assert.equal(
    (await post(guest.key, "voice", { media: 1, track: 0 })).status,
    403,
  );
  assert.equal(
    (await post(guest.key, "seek", { media: 1, time: 0 })).status,
    403,
  );
});

test("guest retry preserves admission and participant identity without duplication", async (t) => {
  const { room, events, post, join } = await start(t);
  const guest = await join("Возврат");
  await room.invoke("admit", guest);
  assert.equal(
    await room.invoke("offer", { id: guest.id, rev: 1, value: { type: "offer", sdp: "v=0\\r\\n" } }),
    true,
  );
  assert.equal((await post(guest.key, "retry")).status, 204);
  const list = (await room.invoke("info")).list.filter((p) => p.approved);
  assert.deepEqual(list.map((p) => p.id), [guest.id]);
  assert.equal(events.at(-1).cmd, "reconnect");
  assert.equal(events.at(-1).id, guest.id);
  assert.equal(
    await room.invoke("offer", { id: guest.id, rev: 2, value: { type: "offer", sdp: "v=0\\r\\n" } }),
    true,
  );
  assert.equal((await post(guest.key, "poll")).status, 200);
});
