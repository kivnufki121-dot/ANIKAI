const { roomMedia, mediaCommand, elapsed, roomReaction } = require("./room-media.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { randomBytes } = require("node:crypto");
const { openTunnel, checkLink } = require("./tunnel.cjs");
const { qrData } = require("./room.cjs");
const token = () => randomBytes(24).toString("base64url");
const clean = (v, n) =>
  typeof v === "string"
    ? v
        .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ")
        .trim()
        .slice(0, n)
    : "";
const actions = ["play", "pause", "forward", "back"];
const pages = new Map([
  ["/", ["guest.html", "text/html"]],
  ["/guest.css", ["guest.css", "text/css"]],
  ["/playback.js", ["playback.js", "text/javascript"]],
  ["/guest.js", ["guest.js", "text/javascript"]],
  ["/icon.svg", ["icon.svg", "image/svg+xml"]],
]);
function validDescription(value, kind) {
  return (
    value?.type === kind &&
    typeof value.sdp === "string" &&
    value.sdp.startsWith("v=0") &&
    value.sdp.length < 64000
  );
}
function candidate(v) {
  if (
    typeof v?.candidate !== "string" ||
    !v.candidate.startsWith("candidate:") ||
    v.candidate.length > 1400
  )
    return null;
  return {
    candidate: v.candidate,
    sdpMid: clean(v.sdpMid, 24) || null,
    sdpMLineIndex:
      Number.isInteger(v.sdpMLineIndex) &&
      v.sdpMLineIndex >= 0 &&
      v.sdpMLineIndex < 8
        ? v.sdpMLineIndex
        : null,
    usernameFragment: clean(v.usernameFragment, 256) || null,
  };
}
function inviteRoom({
  mobile,
  ask,
  send,
  tunnel = openTunnel,
  probe = checkLink,
  expires = 14400000,
  clock = Date.now,
}) {
  let session = null;
  function stop(message) {
    const s = session;
    if (!s) return;
    session = null;
    clearTimeout(s.deadline);
    clearInterval(s.sweep);
    s.abort.abort();
    if (s.server) {
      s.server.close();
      s.server.closeAllConnections();
    }
    s.people.clear();
    if (message) send({ cmd: "ended", reason: message });
  }
  function members(s) {
    return [...s.people.values()].map(({ id, name, approved }) => ({
      id,
      name,
      approved,
    }));
  }
  function notify(s) {
    if (session === s) send({ cmd: "members", list: members(s) });
  }
  function evict(s, p) {
    s.people.delete(p.id);
    notify(s);
  }
  function prune(s) {
    for (const p of s.people.values())
      if (clock() - p.last > 45000 || (!p.approved && clock() - p.born > 90000))
        evict(s, p);
  }
  function chat(s, name, text) {
    text = clean(text, 240);
    if (!text) return;
    s.chat.push({ name, text });
    s.chat = s.chat.slice(-25);
    send({ cmd: "chat", chat: s.chat });
  }
  function reaction(s, name, emoji) {
    emoji = roomReaction(emoji);
    if (!emoji) return false;
    const item = { name: clean(name, 24) || "Гость", emoji, id: Date.now() + Math.random() };
    s.reactions.push(item);
    s.reactions = s.reactions.slice(-24);
    send({ cmd: "reaction", reaction: item });
    return true;
  }
  function serve(s, req, res) {
    const reply = (status, data) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(data ? JSON.stringify(data) : "");
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(self), geolocation=()",
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (
      session !== s ||
      !s.result ||
      req.socket.remoteAddress !== "127.0.0.1" ||
      ![s.host, s.local].includes(req.headers.host) ||
      (req.headers.origin && req.headers.origin !== s.origin)
    )
      return reply(403);
    if (req.method === "GET" && pages.has(req.url)) {
      if (req.url === "/") res.setHeader("X-Anikai-Room", s.marker);
      const [name, type] = pages.get(req.url);
      const file = fs.readFileSync(path.join(mobile, name));
      res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
      res.end(file);
      return;
    }
    if (req.method !== "POST" || req.url !== "/room") return reply(404);
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) return reply(403);
    const key = auth.slice(7),
      invite = key === s.invite;
    const p = invite ? null : [...s.people.values()].find((x) => x.key === key);
    if (!invite && !p) return reply(403);
    if (!req.headers["content-type"]?.startsWith("application/json"))
      return reply(415);
    if (+req.headers["content-length"] > 74000) return reply(413);
    let body = "";
    req.setEncoding("utf8");
    req.on("error", () => reply(400));
    req.on("data", (chunk) => {
      if (body.length <= 74000) body += chunk;
      if (body.length > 74000) reply(413);
    });
    req.on("end", () => {
      if (res.writableEnded || session !== s) return reply(410);
      let m;
      try {
        m = JSON.parse(body);
      } catch {
        return reply(400);
      }
      if (!m || typeof m.cmd !== "string") return reply(400);
      const now = clock();
      if (invite) {
        if (m.cmd !== "join") return reply(403);
        const name = clean(m.name, 24);
        if (!name || name.toLowerCase() === "ведущий") return reply(400);
        prune(s);
        s.joins = s.joins.filter((t) => now - t < 60000);
        if (s.people.size >= 10 || s.joins.length >= 24) return reply(429);
        if (
          [...s.people.values()].some(
            (x) => x.name.toLowerCase() === name.toLowerCase(),
          )
        )
          return reply(409);
        const person = {
          id: token(),
          key: token(),
          name,
          born: now,
          last: now,
          approved: false,
          rev: 0,
          requests: [],
          candidates: [],
        };
        s.people.set(person.id, person);
        s.joins.push(now);
        notify(s);
        return reply(200, { key: person.key });
      }
      if (s.people.get(p.id) !== p || now - p.last > 45000) return reply(403);
      p.requests = p.requests.filter((t) => now - t < 10000);
      if (p.requests.length >= 120) return reply(429);
      p.requests.push(now);
      p.last = now;
      if (m.cmd === "leave") {
        evict(s, p);
        return reply(204);
      }
      if (m.cmd === "poll") {
        if (!p.approved) return reply(200, { pending: true });
        const signal =
          s.live && p.offer
            ? {
                rev: p.rev,
                offer: m.rev === p.rev ? null : p.offer,
                candidates: p.candidates.slice(
                  m.rev === p.rev &&
                    Number.isSafeInteger(m.offset) &&
                    m.offset >= 0
                    ? m.offset
                    : 0,
                ),
              }
            : null;
        return reply(200, {
          live: s.live,
          control: s.control,
          chat: s.chat,
          reactions: s.reactions,
          view: {
            ...s.view,
            age: elapsed(s.stamp, now),
            voiceControl: s.live && s.result.voiceControl,
          },
          signal,
          count: members(s).filter((a) => a.approved).length,
          expires: s.result.until,
        });
      }
      if (!p.approved) return reply(403);
      if (m.cmd === "seek" || m.cmd === "voice") {
        const action = mediaCommand(
          m,
          s.view,
          s.control,
          s.live && s.result.voiceControl,
        );
        if (!action) return reply(403);
        if (now - (p.lastCmd || 0) < 180) return reply(429);
        p.lastCmd = now;
        send(action);
        return reply(204);
      }
      if (m.cmd === "reaction" || m.cmd === "chat" || actions.includes(m.cmd)) {
        if (m.cmd !== "chat" && m.cmd !== "reaction" && !s.control) return reply(403);
        if (m.cmd === "reaction" && !s.live) return reply(403);
        const bucket = m.cmd === "chat" ? "lastChat" : m.cmd === "reaction" ? "lastReaction" : "lastCmd";
        if (now - (p[bucket] || 0) < 180) return reply(429);
        p[bucket] = now;
        if (m.cmd === "chat") chat(s, p.name, m.text);
        else if (m.cmd === "reaction") {
          if (!reaction(s, p.name, m.emoji)) return reply(403);
        }
        else send({ cmd: m.cmd });
        return reply(204);
      }
      if (!s.live) return reply(403);
      if (m.cmd === "retry") {
        if (now - (p.retry || 0) < 6000) return reply(429);
        p.retry = now;
        p.offer = null;
        send({ cmd: "reconnect", id: p.id });
        return reply(204);
      }
      if (!p.offer || m.rev !== p.rev) return reply(409);
      if (
        m.cmd === "answer" &&
        !p.answered &&
        validDescription(m.value, "answer")
      ) {
        p.answered = true;
        send({
          cmd: "answer",
          id: p.id,
          rev: p.rev,
          value: { type: "answer", sdp: m.value.sdp },
        });
        return reply(204);
      }
      if (m.cmd === "ice" && p.received < 42) {
        const ice = candidate(m.value);
        if (!ice) return reply(400);
        p.received++;
        send({ cmd: "ice", id: p.id, rev: p.rev, value: ice });
        return reply(204);
      }
      return reply(400);
    });
  }
  async function start(data) {
    if (session) throw Error("Сначала закройте комнату");
    const s = (session = {
      people: new Map(),
      abort: new AbortController(),
      view: { paused: true, time: 0 },
      chat: [],
      reactions: [],
      invite: token(),
      marker: token(),
      joins: [],
      control: data?.control === true,
      live: data?.live === true,
    });
    try {
      if (!(await ask({ control: s.control, live: s.live })) || session !== s) {
        if (session === s) stop();
        return null;
      }
      const srv = (s.server = http.createServer((req, res) => {
        try {
          serve(s, req, res);
        } catch {
          res.writeHead(500);
          res.end();
        }
      }));
      srv.requestTimeout = 12000;
      srv.headersTimeout = 10000;
      srv.maxConnections = 36;
      await new Promise((ok, fail) => {
        srv.once("error", fail);
        srv.listen(0, "127.0.0.1", ok);
      });
      if (session !== s) {
        srv.close();
        return null;
      }
      const port = srv.address().port;
      s.local = "127.0.0.1:" + port;
      const origin = await tunnel(port, s.abort.signal, () => {
        if (session === s)
          stop("Связь с Cloudflare прервалась. Создайте новую комнату.");
      });
      if (session !== s) return null;
      s.origin = origin;
      s.host = new URL(origin).host;
      const url = origin + "/#" + s.invite;
      s.result = {
        linkStatus: "checking",
        internet: true,
        url,
        qr: qrData(url),
        live: s.live,
        control: s.control,
        shared: false,
        voiceControl: false,
        until: clock() + expires,
      };
      s.result.linkStatus = await probe(s.origin, s.marker, s.abort.signal);
      if (session !== s) return null;
      s.deadline = setTimeout(() => {
        if (session === s) stop("Время комнаты истекло.");
      }, expires);
      s.sweep = setInterval(() => prune(s), 5000);
      return s.result;
    } catch (e) {
      if (session !== s) return null;
      stop();
      throw e;
    }
  }
  async function invoke(cmd, data) {
    const s = session;
    if (cmd === "start") return start(data);
    if (cmd === "info")
      return s?.result ? { ...s.result, list: members(s), chat: s.chat, reactions: s.reactions } : null;
    if (cmd === "end") {
      stop();
      return;
    }
    if (!s?.result) return false;
    if (cmd === "checkLink") {
      if (!s.checking)
        s.checking = probe(s.origin, s.marker, s.abort.signal)
          .then((result) => {
            if (session !== s) return false;
            s.result.linkStatus = result;
            return result;
          })
          .finally(() => {
            s.checking = null;
          });
      return s.checking;
    }
    if (cmd === "voiceControl") {
      if (!s.live || typeof data !== "boolean") return false;
      s.result.voiceControl = data;
      return true;
    }
    if (cmd === "control") {
      if (typeof data !== "boolean") return false;
      s.result.control = s.control = data;
      return true;
    }
    if (cmd === "say") {
      chat(s, "Ведущий", data);
      return true;
    }
    if (cmd === "reaction") return reaction(s, "Ведущий", data);
    if (cmd === "state") {
      s.stamp = clock();
      s.view = {
        ...roomMedia(data, s.live),
        title: clean(data?.title, 160),
        time: Math.max(0, Number(data?.time) || 0),
        episode: Number(data?.episode) || 1,
        paused: !!data?.paused,
        speed: Math.min(4, Math.max(0.25, Number(data?.speed) || 1)),
      };
      return true;
    }
    const p = s.people.get(data?.id);
    if (!p) return false;
    if (cmd === "remove") {
      evict(s, p);
      return true;
    }
    if (cmd === "admit") {
      if (members(s).filter((x) => x.approved).length >= 4)
        throw Error("В комнате уже четыре зрителя");
      p.approved = true;
      notify(s);
      return true;
    }
    if (!p.approved || !s.live) return false;
    if (
      cmd === "offer" &&
      Number.isSafeInteger(data.rev) &&
      data.rev > p.rev &&
      validDescription(data.value, "offer")
    ) {
      p.rev = data.rev;
      p.offer = { type: "offer", sdp: data.value.sdp };
      p.answered = false;
      p.received = 0;
      p.candidates = [];
      return true;
    }
    if (cmd === "ice" && p.rev === data.rev && p.candidates.length < 42) {
      const ice = candidate(data.value);
      if (ice) p.candidates.push(ice);
      return !!ice;
    }
    return false;
  }
  return { invoke, stop, busy: () => !!session };
}
module.exports = { inviteRoom, validDescription, candidate };
