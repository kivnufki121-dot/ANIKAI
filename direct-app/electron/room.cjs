const { roomMedia, mediaCommand, elapsed } = require("./room-media.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  os = require("node:os"),
  { randomBytes } = require("node:crypto");
const qr = require("./qrcode.cjs");
const pages = {
  "/": "text/html; charset=utf-8",
  "/index.html": "text/html; charset=utf-8",
  "/playback.js": "application/javascript",
  "/app.js": "application/javascript",
  "/sw.js": "application/javascript",
  "/app.css": "text/css",
  "/icon.svg": "image/svg+xml",
  "/manifest.webmanifest": "application/manifest+json",
};
const videoTypes = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
  ".mov": "video/quicktime",
};
function isPrivate(ip) {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip);
}
function addresses() {
  let interfaces = {};
  try {
    interfaces = os.networkInterfaces();
  } catch {
    // Some restricted or temporarily unavailable network stacks cannot
    // enumerate adapters. Keep same-machine playback usable in that case.
  }
  return [
    ...new Set([
      ...Object.values(interfaces)
        .flat()
        .filter(Boolean)
        .filter(
          (i) => i.family === "IPv4" && !i.internal && isPrivate(i.address),
        )
        .map((i) => i.address),
      "127.0.0.1",
    ]),
  ];
}
function qrData(link) {
  const code = qr(0, "M");
  code.addData(link);
  code.make();
  return code.createDataURL(5, 20);
}
function clean(s, max) {
  return typeof s === "string"
    ? s
        .replace(/[\u0000-\u001f]/g, " ")
        .trim()
        .slice(0, max)
    : "";
}
function parseRange(raw, size) {
  if (!Number.isSafeInteger(size) || size < 0) return null;
  if (!raw) return [0, size - 1];
  if (typeof raw !== "string" || size === 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(raw);
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const count = Number(m[2]);
    if (!Number.isSafeInteger(count) || count <= 0) return null;
    return [Math.max(0, size - count), size - 1];
  }
  const start = Number(m[1]),
    requestedEnd = m[2] ? Number(m[2]) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start >= size ||
    start > requestedEnd
  )
    return null;
  return [start, Math.min(size - 1, requestedEnd)];
}
function room({ mobile, send, ask, expires = 4 * 3600 * 1000 }) {
  let server,
    active,
    timer,
    stamp,
    play = {},
    chat = [],
    rate = new Map();
  function stop() {
    clearTimeout(timer);
    active = null;
    chat = [];
    play = {};
    rate.clear();
    if (server) {
      server.close();
      server.closeAllConnections();
      server = null;
    }
  }
  function say(name, text) {
    text = clean(text, 240);
    if (!text) return;
    chat.push({ name: clean(name, 24) || "Гость", text });
    chat = chat.slice(-25);
    send({ cmd: "chat", chat });
  }
  async function start({ host, control = false, share = false }) {
    if (server) throw Error("Закройте текущую комнату");
    if (!addresses().includes(host)) throw Error("Выберите локальный адрес");
    const opts = await ask({ host, control, share });
    if (!opts || server) return null;
    const file = opts.file,
      token = randomBytes(24).toString("base64url"),
      cookie = randomBytes(24).toString("hex");
    const mime = file && videoTypes[path.extname(file).toLowerCase()];
    if (file && (!mime || !fs.lstatSync(file).isFile()))
      throw Error("Нужен обычный видеофайл");
    const fingerprint = file && fs.statSync(file);
    let origin = "";
    const handle = async (req, res) => {
      const url = req.url;
      const answer = (status, data = "") => {
        res.writeHead(status);
        res.end(data);
      };
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
      );
      if (
        !active ||
        !isPrivate(req.socket.remoteAddress) ||
        "http://" + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return answer(403);
      if (req.method === "GET" && Object.hasOwn(pages, url)) {
        res.setHeader("Content-Type", pages[url]);
        return answer(
          200,
          fs.readFileSync(path.join(mobile, url === "/" ? "/index.html" : url)),
        );
      }
      if (url === "/media" && file && ["HEAD", "GET"].includes(req.method)) {
        if (
          !(req.headers.cookie || "").split("; ").includes("aniMedia=" + cookie)
        )
          return answer(403);
        const st = fs.lstatSync(file);
        if (
          !st.isFile() ||
          st.ino !== fingerprint.ino ||
          st.size !== fingerprint.size ||
          st.mtimeMs !== fingerprint.mtimeMs
        )
          return answer(409);
        const range = parseRange(req.headers.range, st.size);
        if (!range) {
          res.setHeader("Content-Range", "bytes */" + st.size);
          return answer(416);
        }
        const [start, end] = range;
        res.setHeader("Content-Type", mime);
        res.setHeader("Content-Length", end - start + 1);
        res.setHeader("Accept-Ranges", "bytes");
        if (req.headers.range)
          res.setHeader(
            "Content-Range",
            "bytes " + start + "-" + end + "/" + st.size,
          );
        res.writeHead(req.headers.range ? 206 : 200);
        if (req.method === "HEAD" || st.size === 0) return res.end();
        const stream = fs.createReadStream(file, { start, end });
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
        return;
      }
      if (req.headers.authorization !== "Bearer " + token) return answer(403);
      if (url === "/sync" && req.method === "GET") {
        if (file)
          res.setHeader(
            "Set-Cookie",
            "aniMedia=" + cookie + "; HttpOnly; SameSite=Strict; Path=/media",
          );
        res.setHeader("Content-Type", "application/json");
        return answer(
          200,
          JSON.stringify({
            ...play,
            age: elapsed(stamp, Date.now()),
            shared: !!file,
            control: active.result.control,
            chat,
          }),
        );
      }
      if (url !== "/cmd" || req.method !== "POST") return answer(404);
      const ip = req.socket.remoteAddress;
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return answer(413);
      }
      if (active?.token !== token) return answer(403);
      const msg = JSON.parse(body);
      const bucket = ip + (msg.cmd === "chat" ? "/chat" : "/control");
      if (Date.now() - (rate.get(bucket) || 0) < 160) return answer(429);
      rate.set(bucket, Date.now());
      if (msg.cmd === "seek") {
        const action = mediaCommand(msg, play, active.result.control);
        if (!action) return answer(403);
        send(action);
      } else if (msg.cmd === "chat") say(msg.name, msg.text);
      else if (
        active.result.control &&
        ["play", "pause", "forward", "back"].includes(msg.cmd)
      )
        send({ cmd: msg.cmd });
      else return answer(403);
      return answer(204);
    };
    const srv = (server = http.createServer((req, res) =>
      handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(400);
        res.end();
      }),
    ));
    srv.maxConnections = 36;
    srv.requestTimeout = 10000;
    try {
      await new Promise((ok, fail) => {
        srv.once("error", fail);
        srv.listen(0, host, ok);
      });
      origin = "http://" + host + ":" + srv.address().port;
      const url = origin + "/#" + token;
      const result = {
        url,
        qr: qrData(url),
        shared: !!file,
        control: control === true,
      };
      active = { token, result };
      timer = setTimeout(() => {
        stop();
        send({ cmd: "ended" });
      }, expires);
      timer.unref();
      return result;
    } catch (e) {
      stop();
      throw e;
    }
  }
  async function invoke(cmd, data) {
    switch (cmd) {
      case "addresses":
        return addresses();
      case "start":
        return start(data);
      case "info":
        return active?.result || null;
      case "end":
        return stop();
      case "control":
        if (!active || typeof data !== "boolean") return false;
        active.result.control = data;
        return true;
      case "say":
        if (active) say("Ведущий", data);
        break;
      case "state":
        if (active) {
          stamp = Date.now();
          play = {
            ...roomMedia(data),
            title: clean(data?.title, 160),
            episode: Number(data?.episode) || 1,
            paused: !!data?.paused,
            time: Math.max(0, Number(data?.time) || 0),
            speed: Math.min(4, Math.max(0.25, Number(data?.speed) || 1)),
          };
        }
        return !!active;
      default:
        throw Error("Неизвестная команда");
    }
  }
  return { invoke, stop };
}
module.exports = { room, addresses, parseRange, isPrivate, qrData };
