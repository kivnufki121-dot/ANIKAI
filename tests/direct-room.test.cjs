const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { standalone, guestAssets } = require("../scripts/build-guest.cjs");
const { checkLink } = require("../electron/tunnel.cjs");
const { inviteRoom } = require("../electron/internet.cjs");
const pair = import("../src/pair.mjs");

const sdp = [
  "v=0",
  "a=fingerprint:sha-256 00:11",
  "a=ice-ufrag:demo",
  "m=audio 9 UDP/TLS/RTP/SAVPF 0",
  "m=video 9 UDP/TLS/RTP/SAVPF 96",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
  "a=candidate:1 1 UDP 1 192.0.2.1 20000 typ host",
  "",
].join("\r\n");
test("direct codes accept whitespace and reject swapped roles, truncation, expiry, invalid sessions and compressed overflow", async () => {
  const tools = (await pair).pairTools();
  const key = tools.id(),
    until = Date.now() + tools.lifetime;
  const code = await tools.encode({ type: "offer", sdp }, key, until);
  const restored = await tools.decode(
    " " + code.slice(0, 35) + "\n" + code.slice(35),
    "offer",
  );
  assert.deepEqual(restored, {
    key,
    until,
    description: { type: "offer", sdp },
  });
  await assert.rejects(tools.decode(code, "answer"));
  await assert.rejects(tools.decode(code.slice(0, -8), "offer"));
  await assert.rejects(tools.decode("ANI1." + "X".repeat(68000), "offer"));
  const expired = await tools.encode(
    { type: "answer", sdp },
    key,
    Date.now() - 1,
  );
  await assert.rejects(tools.decode(expired, "answer"), /Срок/);
  await assert.rejects(
    tools.encode({ type: "answer", sdp: "v=0\r\n" }, key, until),
  );
  const invalid =
    "ANI1." +
    require("node:zlib").gzipSync("x".repeat(80000)).toString("base64url");
  await assert.rejects(tools.decode(invalid, "offer"));
});
function fixture() {
  const sent = [],
    events = [],
    stages = [];
  const dc = {
    readyState: "open",
    bufferedAmount: 0,
    send: (s) => sent.push(JSON.parse(s)),
    close() {},
  };
  const pc = {
    iceGatheringState: "complete",
    createDataChannel: () => dc,
    createOffer: async () => ({ type: "offer", sdp }),
    async setLocalDescription(d) {
      this.localDescription = d;
    },
    async setRemoteDescription(d) {
      this.remoteDescription = d;
    },
    close() {
      this.closed = true;
    },
  };
  return {
    sent,
    events,
    stages,
    dc,
    pc,
    receive: (m) => dc.onmessage({ data: JSON.stringify(m) }),
  };
}
test("a direct guest needs a matching answer and cannot request host operations or bypass revoked permissions", async (t) => {
  const { directHost, pairTools } = await pair;
  const { pc, dc, sent, events, receive, stages } = fixture(),
    tools = pairTools();
  const room = directHost(
    pc,
    (m) => events.push(m),
    (s) => stages.push(s),
  );
  t.after(room.close);
  const info = await room.offer(false);
  const { key, until } = await tools.decode(info.url, "offer");
  await room.invoke("state", {
    title: "Example",
    time: 5,
    media: 5,
    duration: 20,
    track: 0,
    tracks: ["AniDub", "AniStar"],
    url: "private",
    credential: "sensitive",
  });
  assert.equal(sent.length, 0);
  receive({ cmd: "chat", text: "early" });
  assert.equal(events.length, 0);
  await assert.rejects(
    room.accept(await tools.encode({ type: "answer", sdp }, tools.id(), until)),
    /другой/,
  );
  assert.equal(pc.remoteDescription, undefined);
  const answer = await tools.encode({ type: "answer", sdp }, key, until);
  await room.accept(answer);
  await assert.rejects(room.accept(answer));
  dc.onopen();
  assert.deepEqual(stages, ["connecting", "connected"]);
  assert.equal(sent.at(-1).control, false);
  assert.ok(
    !JSON.stringify(sent).includes("private") &&
      !JSON.stringify(sent).includes("sensitive"),
  );
  for (const cmd of [
    "control",
    "voiceControl",
    "end",
    "remove",
    "pause",
    "play",
    "voice",
    "seek",
    "saveGuest",
  ])
    receive({ cmd, media: 5, track: 1, time: 8 });
  assert.equal(events.length, 0);
  await room.invoke("voiceControl", true);
  receive({ cmd: "voice", media: 2, track: 1 });
  receive({ cmd: "voice", media: 5, track: 4 });
  receive({ cmd: "voice", media: 5, track: 1, secret: "not sent" });
  assert.deepEqual(events, [{ cmd: "voice", media: 5, track: 1 }]);
  await room.invoke("voiceControl", false);
  await room.invoke("control", true);
  await new Promise((r) => setTimeout(r, 180));
  receive({ cmd: "voice", media: 5, track: 1 });
  receive({ cmd: "seek", media: 5, time: 1000 });
  receive({ cmd: "seek", media: 5, time: 18 });
  assert.deepEqual(events.at(-1), { cmd: "seek", media: 5, time: 18 });
  await room.invoke("control", false);
  await new Promise((r) => setTimeout(r, 180));
  receive({ cmd: "pause" });
  assert.equal(events.length, 2);
  receive({ cmd: "chat", text: "Привет", name: "Ведущий" });
  assert.deepEqual(events.at(-1).chat, [{ name: "Гость", text: "Привет" }]);
  receive({ cmd: "leave" });
  assert.equal(events.at(-1).cmd, "ended");
  assert.equal(pc.closed, true);
});
test("guest HTML works as one file with hash-bound CSS and JS, no external script or fixed room code", () => {
  const file = standalone(),
    assets = guestAssets();
  assert.ok(assets.js.includes("pairTools()"));
  assert.match(assets.html, /id="hideReactions"/);
  assert.match(assets.js, /Показывать реакции/);
  assert.doesNotMatch(
    file,
    /<script[^>]+src=|<link[^>]+stylesheet|ANI1\.[\w-]{25,}/i,
  );
  for (const tag of ["style", "script"]) {
    const body = file.split("<" + tag + ">")[1].split("</" + tag + ">")[0];
    const hash = crypto.createHash("sha256").update(body).digest("base64");
    assert.ok(file.includes("'sha256-" + hash + "'"));
  }
  assert.equal(
    fs
      .readFileSync(
        path.join(__dirname, "../direct-app/dist/ANIKAI-Guest.html"),
        "utf8",
      )
      .replaceAll("\r\n", "\n"),
    file,
  );
});
test("link verification retries DNS, detects wrong hosts, respects rate limits and never transmits an invite", async () => {
  const ok = new AbortController();
  const origin = "https://test-room.trycloudflare.com";
  let calls = 0;
  const dns = () => {
    throw Object.assign(Error(), { cause: { code: "ENOTFOUND" } });
  };
  const request = async (url, opts) => {
    calls++;
    assert.equal(url, origin + "/");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.headers, undefined);
    if (calls === 1) return dns();
    return new Response(null, {
      status: 200,
      headers: { "X-Anikai-Room": "marker" },
    });
  };
  assert.equal(await checkLink(origin, "marker", ok.signal, request, 1), "ok");
  assert.equal(calls, 2);
  assert.equal(await checkLink(origin, "other", ok.signal, request, 1), "page");
  assert.equal(await checkLink(origin, "marker", ok.signal, dns, 1), "dns");
  calls = 0;
  assert.equal(
    await checkLink(
      origin,
      "marker",
      ok.signal,
      () => {
        calls++;
        return new Response(null, { status: 429 });
      },
      1,
    ),
    "limited",
  );
  assert.equal(calls, 1);
  ok.abort();
  await assert.rejects(checkLink(origin, "marker", ok.signal, request, 1), {
    name: "AbortError",
  });
});
test("rechecking a link preserves admission rights and the same invitation, deduplicates requests and aborts on close", async (t) => {
  let count = 0,
    marker,
    signal;
  const room = inviteRoom({
    mobile: path.join(__dirname, "../mobile"),
    ask: async () => true,
    send: () => {},
    tunnel: async (port) => "http://127.0.0.1:" + port,
    probe: async (origin, n, abort) => {
      signal = abort;
      marker = n;
      if (++count === 1) return "dns";
      await new Promise((r) => setTimeout(r, 10));
      return checkLink(origin, n, abort);
    },
  });
  t.after(room.stop);
  const result = await room.invoke("start", { live: true, control: true });
  assert.equal(result.linkStatus, "dns");
  const [base, key] = result.url.split("#");
  assert.notEqual(key, marker);
  const page = await fetch(base);
  assert.equal(page.headers.get("x-anikai-room"), marker);
  assert.ok(!(await page.text()).includes(key));
  assert.deepEqual(
    await Promise.all([room.invoke("checkLink"), room.invoke("checkLink")]),
    ["ok", "ok"],
  );
  assert.equal(count, 2);
  const current = await room.invoke("info");
  assert.equal(current.url, result.url);
  assert.equal(current.control, true);
  assert.equal(current.linkStatus, "ok");
  room.stop();
  assert.equal(signal.aborted, true);
});
