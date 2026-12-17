// Serve only packaged, read-only UI assets; no localhost server or file:// fetch for the interface.
const fs = require("node:fs/promises");
const path = require("node:path");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mpd": "application/dash+xml",
  ".m4s": "video/iso.segment",
  ".mp4": "video/mp4",
  ".m3u8": "application/vnd.apple.mpegurl",
  ".ts": "video/mp2t",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
function staticHandler(root) {
  root = path.resolve(root);
  return async (req) => {
    try {
      const u = new URL(req.url);
      if (
        u.protocol !== "anikai-app:" ||
        u.host !== "app" ||
        !["GET", "HEAD"].includes(req.method)
      )
        return new Response("Forbidden", { status: 403 });
      const decoded = decodeURIComponent(u.pathname);
      if (
        decoded.includes("\\") ||
        decoded.includes("\0") ||
        decoded.includes(":")
      )
        return new Response("Forbidden", { status: 403 });
      const f = path.resolve(root, "." + decoded),
        rel = path.relative(root, f);
      if (
        !rel ||
        rel === ".." ||
        rel.startsWith(".." + path.sep) ||
        path.isAbsolute(rel)
      )
        return new Response("Forbidden", { status: 403 });
      const type = types[path.extname(f).toLowerCase()];
      if (!type) return new Response("Not found", { status: 404 });
      const real = await fs.realpath(f),
        realRoot = await fs.realpath(root),
        realRel = path.relative(realRoot, real);
      if (
        !realRel ||
        realRel === ".." ||
        realRel.startsWith(".." + path.sep) ||
        path.isAbsolute(realRel)
      )
        return new Response("Forbidden", { status: 403 });
      const st = await fs.stat(real);
      if (!st.isFile() || st.size > 32 * 1024 * 1024)
        return new Response("Not found", { status: 404 });
      const headers = {
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      };
      let start = 0,
        end = st.size - 1,
        status = 200;
      const range = req.headers.get("range");
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!m || (!m[1] && !m[2]))
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${st.size}` },
          });
        if (!m[1]) {
          const n = Number(m[2]);
          start = Math.max(0, st.size - n);
        } else {
          start = Number(m[1]);
          if (m[2]) end = Math.min(end, Number(m[2]));
        }
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start > end ||
          start >= st.size
        )
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${st.size}` },
          });
        status = 206;
        headers["Content-Range"] = `bytes ${start}-${end}/${st.size}`;
      }
      headers["Content-Length"] = String(Math.max(0, end - start + 1));
      return new Response(
        req.method === "HEAD"
          ? null
          : (await fs.readFile(real)).subarray(start, end + 1),
        { status, headers },
      );
    } catch {
      return new Response("Not found", { status: 404 });
    }
  };
}
module.exports = { staticHandler };
