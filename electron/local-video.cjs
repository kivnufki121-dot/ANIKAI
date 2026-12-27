const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const videoTypes = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
  ".mov": "video/quicktime",
};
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

// Only called with paths already registered for this profile. A file://
// response can leave Chromium with a zero-length seekable range.
async function localVideo(req, file) {
  try {
    const type = videoTypes[path.extname(file).toLowerCase()];
    const stat = await fs.promises.stat(file);
    if (!type || !stat.isFile()) return new Response(null, { status: 404 });
    const raw = req.headers.get("range");
    const range = parseRange(raw, stat.size);
    const headers = {
      "Access-Control-Allow-Origin": "anikai-app://app",
      "Accept-Ranges": "bytes",
      "Content-Type": type,
      "Cache-Control": "no-store",
    };
    if (!range) {
      headers["Content-Range"] = `bytes */${stat.size}`;
      return new Response(null, { status: 416, headers });
    }
    const [start, end] = range;
    if (raw) headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    headers["Content-Length"] = String(end - start + 1);
    const body = req.method === "HEAD" || !stat.size ? null : Readable.toWeb(
      fs.createReadStream(file, { start, end, signal: req.signal }),
      { strategy: { highWaterMark: 256 * 1024, size: chunk => chunk.byteLength } },
    );
    return new Response(body, { status: raw ? 206 : 200, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}
module.exports = { videoTypes, parseRange, localVideo };
