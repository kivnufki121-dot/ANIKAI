const fs = require("node:fs"),
  path = require("node:path"),
  https = require("node:https"),
  { randomUUID } = require("node:crypto");
const {
  safeLookup,
  streamURL,
  streamKind,
} = require("./provider-discovery.cjs");
const limit = 16 * 1024 ** 3,
  reserve = 128 * 1024 ** 2;
function free(dir) {
  const st = fs.statfsSync(dir);
  return st.bavail * st.bsize;
}
function response(url, offset, tag, signal) {
  return new Promise((ok, fail) => {
    const headers = { "Accept-Encoding": "identity" };
    if (offset) {
      headers.Range = "bytes=" + offset + "-";
      headers["If-Range"] = tag;
    }
    const req = https.get(
      streamURL(url),
      { family: 4, lookup: safeLookup, agent: false, signal, headers },
      ok,
    );
    req.on("error", fail);
    req.setTimeout(30000, () => req.destroy(Error("Время ожидания истекло")));
  });
}
async function transfer(job, partial, signal, request = response) {
  let offset = 0;
  if (fs.existsSync(partial)) {
    const s = fs.lstatSync(partial);
    if (!s.isFile() || s.nlink !== 1) throw Error("Заменён временный файл");
    if (job.tag && s.size < job.total) offset = s.size;
  }
  const res = await request(job.url, offset, job.tag, signal);
  let handle;
  try {
    const h = res.headers,
      n = Number(h["content-length"]),
      etag = h.etag || "";
    if (res.statusCode === 200) offset = 0;
    else if (
      !offset ||
      res.statusCode !== 206 ||
      h["content-range"] !==
        "bytes " + offset + "-" + (job.total - 1) + "/" + job.total ||
      offset + n !== job.total ||
      etag !== job.tag
    )
      throw Error("Сервер отклонил запрос или файл изменился");
    if (
      !Number.isSafeInteger(n) ||
      n <= 0 ||
      offset + n > limit ||
      (h["content-encoding"] && h["content-encoding"] !== "identity")
    )
      throw Error("Нужен известный размер до 16 ГБ");
    if (free(path.dirname(partial)) < n + reserve)
      throw Error("Недостаточно места");
    job.total = n + offset;
    job.done = offset;
    job.tag = /^"[^"]+"$/.test(etag) ? etag : "";
    if (!offset && fs.existsSync(partial)) fs.unlinkSync(partial);
    handle = await fs.promises.open(partial, offset ? "a" : "wx", 0o600);
    for await (const buf of res) {
      signal.throwIfAborted();
      if (job.done + buf.length > job.total) throw Error("Размер превышен");
      await handle.writeFile(buf);
      job.done += buf.length;
    }
    if (job.done !== job.total) throw Error("Передача прервана");
    await handle.close();
    handle = null;
    const head = Buffer.alloc(32),
      f = fs.openSync(partial, "r");
    try {
      fs.readSync(f, head);
    } finally {
      fs.closeSync(f);
    }
    if (streamKind(head) !== "file")
      throw Error("Получен неподдерживаемый формат видео");
  } finally {
    res.destroy();
    if (handle) await handle.close();
  }
}
function createQueue(root, { register, unregister, notify = () => {} }) {
  const index = path.join(root, "downloads.json");
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(index, "utf8"));
    } catch {
      return [];
    }
  };
  let jobs = read();
  if (!Array.isArray(jobs)) jobs = [];
  jobs = jobs.filter(
    (j) =>
      /^[a-f0-9-]{36}$/.test(j?.id) &&
      path.isAbsolute(j.dir || "") &&
      /^(mp4|webm|mov|ogv|m4v)$/.test(j.ext),
  );
  for (const j of jobs) if (j.state !== "ready") j.state = "paused";
  let controller,
    active,
    closed = false;
  function save() {
    const tmp = index + "." + randomUUID() + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(jobs), { mode: 0o600 });
    fs.renameSync(tmp, index);
    if (!closed) notify();
  }
  const file = (j) => path.join(j.dir, "ANIKAI-" + j.id + "." + j.ext);
  async function next() {
    if (active || closed) return;
    const j = jobs.find((j) => j.state === "queued");
    if (!j) return;
    active = j;
    controller = new AbortController();
    j.state = "running";
    j.error = "";
    try {
      const p = file(j);
      await transfer(j, p + ".part", controller.signal);
      controller.signal.throwIfAborted();
      try {
        fs.linkSync(p + ".part", p);
      } catch (e) {
        if (
          !["EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EXDEV"].includes(
            e.code,
          )
        )
          throw e;
        await fs.promises.copyFile(p + ".part", p, fs.constants.COPYFILE_EXCL);
      }
      fs.unlinkSync(p + ".part");
      register(j.id, p);
      j.state = "ready";
    } catch (e) {
      j.state = controller.signal.aborted ? "paused" : "error";
      j.error = j.state === "error" ? e.message.slice(0, 200) : "";
    } finally {
      active = null;
      controller = null;
      save();
      void next();
    }
  }
  function list() {
    return jobs.map(({ url, dir, tag, ...r }) => ({
      ...r,
      local: r.state === "ready" ? "anikai-media://" + r.id + "/video" : null,
    }));
  }
  function enqueue(dir, rows) {
    if (
      !path.isAbsolute(dir) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > 100 ||
      jobs.length + rows.length > 500
    )
      throw Error("До 100 серий за раз, до 500 загрузок");
    const entries = rows.map(({ title, key, url, name }) => {
      const u = streamURL(url),
        ext = u.pathname
          .match(/\.(mp4|mov|webm|m4v|ogv)$/i)?.[1]
          ?.toLowerCase();
      if (
        !ext ||
        typeof key !== "string" ||
        !/^[-a-zA-Z0-9_:.]{1,140}:\d+(?:\.\d{1,2})?$/.test(key)
      )
        throw Error("Требуется прямая ссылка на видео");
      return {
        id: randomUUID(),
        title: String(title).slice(0, 150),
        name: String(name).slice(0, 140),
        key,
        url,
        dir,
        ext,
        state: "queued",
        done: 0,
        total: 0,
      };
    });
    for (const e of entries)
      if (!jobs.some((j) => j.key === e.key && j.url === e.url)) jobs.push(e);
    save();
    void next();
    return list();
  }
  function command(action, id) {
    const j = jobs.find((row) => row.id === id);
    if (!j) throw Error("Нет загрузки");
    if (action === "pause" && j === active) controller.abort();
    else if (action === "pause" && j.state === "queued") j.state = "paused";
    else if (action === "resume" && ["paused", "error"].includes(j.state))
      j.state = "queued";
    else if (action === "remove" && j !== active) {
      const p = file(j) + (j.state === "ready" ? "" : ".part");
      if (fs.existsSync(p)) {
        if (
          !fs.lstatSync(p).isFile() ||
          (j.state === "ready" && fs.statSync(p).size !== j.total)
        )
          throw Error("Файл изменился");
        fs.unlinkSync(p);
      }
      if (j.state === "ready") unregister(j.id);
      jobs = jobs.filter((x) => x !== j);
    }
    save();
    void next();
    return list();
  }
  return {
    enqueue,
    list,
    command,
    close() {
      closed = true;
      controller?.abort();
      save();
    },
  };
}
module.exports = { transfer, createQueue, free };
