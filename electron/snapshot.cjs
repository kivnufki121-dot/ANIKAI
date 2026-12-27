// Persist only metadata, never playable URLs, credentials or provider video responses.
const { DatabaseSync } = require("node:sqlite");
const { query } = require("./catalog.cjs");
const { merge } = require("./multi.cjs");
const TTL = 7 * 24 * 60 * 60 * 1000;
function metadata(a) {
  if (
    !a ||
    !(Number.isSafeInteger(a.id) || typeof a.id === "string") ||
    typeof (a.russian || a.name) !== "string"
  )
    return null;
  const result = { id: a.id };
  for (const k of ["russian", "name", "aired_on", "kind", "status", "provider"])
    if (typeof a[k] === "string") result[k] = a[k].slice(0, 500);
  for (const k of [
    "duration",
    "episodes",
    "episodes_aired",
    "providerId",
    "shikimoriId",
  ])
    if (Number.isSafeInteger(a[k])) result[k] = a[k];
  if (typeof a.completionVerified === "boolean")
    result.completionVerified = a.completionVerified;
  if (Number.isFinite(Number(a.score))) result.score = Number(a.score);
  if (Array.isArray(a.genres))
    result.genres = a.genres
      .slice(0, 40)
      .filter((g) => g && typeof (g.russian || g.name) === "string")
      .map((g) => ({
        name: String(g.name || g.russian).slice(0, 100),
        russian: String(g.russian || g.name).slice(0, 100),
      }));
  if (Array.isArray(a.studios))
    result.studios = a.studios
      .slice(0, 30)
      .map((s) => (typeof s === "string" ? s : s?.name))
      .filter((s) => typeof s === "string" && s.trim())
      .map((name) => ({ name: name.trim().slice(0, 100) }));
  const original = a.image?.original || a.poster?.originalUrl;
  if (typeof original === "string" && original.length < 2048) {
    try {
      let u = new URL(original, "https://shikimori.io"); // Shikimori appends a numeric cache timestamp. Do not retain URL parameters.
      if (
        u.origin === "https://shikimori.io" &&
        /^\/system\/animes\/(?:original|preview)\/\d+\.(?:jpg|png|webp)$/.test(
          u.pathname,
        ) &&
        /^\?\d+$/.test(u.search)
      )
        u.search = "";
      if (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash
      )
        result.image = { original: u.href };
    } catch {}
  }
  return result;
}
function openSnapshots(filename, { now = Date.now, maxAge = TTL } = {}) {
  const db = new DatabaseSync(filename);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS snapshots (key TEXT PRIMARY KEY, ts INTEGER NOT NULL, payload TEXT NOT NULL)",
  );
  const read = db.prepare("SELECT ts,payload FROM snapshots WHERE key=?");
  const write = db.prepare(
    "INSERT INTO snapshots VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET ts=excluded.ts,payload=excluded.payload",
  );
  return {
    save(key, result) {
      const ts = now(),
        payload = JSON.stringify({
          list: result.list.map(metadata).filter(Boolean),
          hasMore: !!result.hasMore,
        });
      if (payload.length > 250000) return;
      write.run(key, ts, payload);
      db.prepare("DELETE FROM snapshots WHERE ts < ?").run(ts - maxAge);
      db.exec(
        "DELETE FROM snapshots WHERE key NOT IN (SELECT key FROM snapshots ORDER BY ts DESC,key DESC LIMIT 80)",
      );
    },
    get(key) {
      const r = read.get(key);
      if (!r || now() - r.ts > maxAge || now() < r.ts) return null;
      try {
        return { ...JSON.parse(r.payload), cachedAt: r.ts };
      } catch {
        return null;
      }
    },
    clear() {
      db.exec("DELETE FROM snapshots");
    },
    close() {
      db.close();
    },
  };
}
function createSnapshots(shiki, libria, cache) {
  const pending = new Map();
  let epoch = 0;
  function context(mode, input) {
    if (!["all", "shiki", "libria"].includes(mode))
      throw Error("Неизвестный каталог");
    const q = Object.fromEntries(query(input));
    let names =
      mode === "all"
        ? ["Shikimori", "AniLiberty"]
        : mode === "libria"
          ? ["AniLiberty"]
          : ["Shikimori"];
    if (q.studio || q.score || q.status === "anons")
      names = names.filter((n) => n !== "AniLiberty");
    return { q, names };
  }
  const keyFor = (name, q) => name + ":" + query(q).toString();
  function cached(name, q) {
    try {
      const result = cache.get(keyFor(name, q));
      return result ? { ...result, name } : null;
    } catch {
      return null;
    }
  }
  function combine(results) {
    const a = results.find((r) => r.name === "Shikimori"),
      b = results.find((r) => r.name === "AniLiberty");
    return {
      list: merge(a?.list || [], b?.list || []),
      hasMore: results.some((r) => r.hasMore),
      errors: results
        .filter((r) => r.error && r.cachedAt === undefined)
        .map((r) => r.name + ": " + r.error),
      cached: results
        .filter((r) => r.cachedAt !== undefined)
        .map((r) => ({ name: r.name, at: r.cachedAt })),
    };
  }
  function one(name, q) {
    const key = keyFor(name, q);
    if (pending.has(key)) return pending.get(key);
    const generation = epoch;
    const job = (async () => {
      try {
        const result =
          name === "Shikimori"
            ? await shiki.catalog(q).then((list) => ({
                list,
                hasMore: list.length >= Number(q.limit || 18),
              }))
            : await libria.catalog(q);
        if (generation === epoch) {
          try {
            cache.save(key, result);
          } catch {}
        }
        return { ...result, name };
      } catch (e) {
        const result = generation === epoch ? cached(name, q) : null;
        if (result) return { ...result, error: "кэш" };
        return {
          name,
          error: "недоступен",
          list: [],
          hasMore: false,
          failed: true,
        };
      }
    })();
    pending.set(key, job);
    job.finally(() => {
      if (pending.get(key) === job) pending.delete(key);
    });
    return job;
  }
  return {
    peek(mode, input) {
      const { q, names } = context(mode, input);
      const results = names.map((n) => cached(n, q)).filter(Boolean);
      if (!results.length) return null;
      return combine(results);
    },
    async catalog(mode, input, onPreview) {
      const { q, names } = context(mode, input);
      if (!names.length) return combine([]);
      const generation = epoch;
      let timer;
      async function load(name) {
        const result = await one(name, q);
        // Avoid an extra render when the providers finish together.
        if (onPreview && names.length > 1 && !timer &&
            !result.error && result.list?.length) {
          timer = setTimeout(() => {
            if (generation === epoch) onPreview({ name, list: result.list });
          }, 80);
        }
        return result;
      }
      try {
        const results = await Promise.all(names.map(load));
        if (results.every((r) => r.failed))
          throw Error("Каталоги недоступны, сохранённой страницы нет");
        return combine(results);
      } finally {
        clearTimeout(timer);
      }
    },
    clear() {
      epoch++;
      pending.clear();
      return cache.clear();
    },
  };
}
module.exports = { openSnapshots, createSnapshots, metadata };
