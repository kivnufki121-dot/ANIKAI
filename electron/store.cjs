const { DatabaseSync } = require("node:sqlite");
const keys = new Set([
  "favorites",
  "history",
  "sources",
  "library",
  "settings",
  "localMedia",
]);
const exportKeys = new Set([
  "favorites",
  "history",
  "sources",
  "library",
  "settings",
]);
const MAX_KEY = 10_000_000,
  MAX_BACKUP = 52_000_000;
function encode(key, value) {
  if (
    !keys.has(key) ||
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  )
    throw Error("Некорректные данные");
  if (key === "settings" && Object.hasOwn(value, "kodikLinks")) {
    value = { ...value };
    delete value.kodikLinks;
  }
  let json = JSON.stringify(value);
  if (json.length > MAX_KEY) throw Error("Слишком много данных");
  return json;
}
function webURL(s) {
  if (typeof s !== "string") return false;
  try {
    const u = new URL(s);
    return (
      ["https:", "http:"].includes(u.protocol) && !u.username && !u.password
    );
  } catch {
    return false;
  }
}
function validVariant(v) {
  return Number.isSafeInteger(v?.height) && v.height > 0 && webURL(v.url);
}
function validateBackup(data) {
  if (
    !data ||
    data.version !== 1 ||
    typeof data !== "object" ||
    Array.isArray(data)
  )
    throw Error("Неизвестный формат резервной копии");
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_BACKUP)
    throw Error("Слишком большая копия");
  const entries = [];
  for (const k of exportKeys)
    if (Object.hasOwn(data, k)) {
      const v = data[k],
        json = encode(k, v);
      if (k === "sources")
        for (const list of Object.values(v)) {
          if (
            !Array.isArray(list) ||
            list.some(
              (s) =>
                !s ||
                typeof s.id !== "string" ||
                typeof s.name !== "string" ||
                !webURL(s.url) ||
                (s.variants !== undefined &&
                  (!Array.isArray(s.variants) ||
                    !s.variants.every(validVariant))),
            )
          )
            throw Error("Недопустимый источник в резервной копии");
        }
      entries.push([k, json]);
    }
  if (!entries.length) throw Error("В копии нет данных");
  return entries;
}
// Portable backups deliberately omit machine-specific URLs. Keep only links already
// registered on this PC, never accept local paths or media IDs from an imported file.
function keepLocalSources(imported, existing, media) {
  const out = Object.create(null);
  for (const [k, v] of Object.entries(imported || {})) out[k] = [...v];
  for (const [k, list] of Object.entries(existing || {})) {
    if (k === "demo:1" || !Array.isArray(list)) continue;
    for (const s of list) {
      if (
        typeof s?.url !== "string" ||
        !/^anikai-media:\/\/[a-f0-9-]+\/video$/i.test(s.url)
      )
        continue;
      const id = new URL(s.url).hostname;
      if (!Object.hasOwn(media || {}, id)) continue;
      const dest = out[k] || (out[k] = []);
      const conflict = dest.findIndex((x) => x.id === s.id || x.url === s.url);
      if (conflict >= 0) dest[conflict] = s;
      else dest.push(s);
    }
  }
  return out;
}
const fs = require("node:fs"),
  path = require("node:path");
const statuses = new Set([
  "Смотрю",
  "Просмотрено",
  "Запланировано",
  "Отложено",
  "Брошено",
]);
function cleanListRow(row) {
  const a = row?.anime,
    id = a?.id;
  if (
    !(Number.isSafeInteger(id) && id > 0 && id <= 999999999) &&
    !(typeof id === "string" && /^libria-[1-9]\d{0,8}$/.test(id))
  )
    throw Error("Неподдерживаемый ID тайтла");
  if (
    !statuses.has(row.status) ||
    !Number.isInteger(row.rating ?? 0) ||
    (row.rating ?? 0) < 0 ||
    (row.rating ?? 0) > 10
  )
    throw Error("Недопустимый статус или оценка");
  const anime = require("./snapshot.cjs").metadata(a);
  if (!anime || a.demo || !(anime.russian || anime.name))
    throw Error("Некорректный тайтл");
  return { anime, status: row.status, rating: row.rating ?? 0 };
}
function exportAnimeList(library) {
  const items = [];
  for (const row of Object.values(library || {})) {
    try {
      items.push(cleanListRow(row));
    } catch {}
  }
  if (items.length > 10000) throw Error("Список слишком большой");
  return { format: "anikai-anime-list", version: 1, items };
}
function parseAnimeList(data) {
  if (
    data?.format !== "anikai-anime-list" ||
    data.version !== 1 ||
    !Array.isArray(data.items) ||
    data.items.length > 10000 ||
    JSON.stringify(data).length > 5000000
  )
    throw Error("Неизвестный формат или размер списка");
  return data.items.map(cleanListRow);
}
function mergeList(existing, items, now = Date.now()) {
  const library = { ...existing };
  let added = 0,
    skipped = 0;
  for (const row of items) {
    const id = String(row.anime.id);
    if (Object.hasOwn(library, id)) {
      skipped++;
      continue;
    }
    library[id] = { ...row, updated: now };
    added++;
  }
  return { library, added, skipped };
}
function portableBackup(data) {
  const out = { version: 1 };
  for (const k of exportKeys) if (Object.hasOwn(data, k)) out[k] = data[k];
  if (out.sources)
    out.sources = Object.fromEntries(
      Object.entries(out.sources)
        .filter(([k, v]) => k !== "demo:1" && Array.isArray(v))
        .map(([k, v]) => [
          k,
          v.filter(
            (x) =>
              x &&
              typeof x.id === "string" &&
              typeof x.name === "string" &&
              webURL(x.url) &&
              (x.variants === undefined ||
                (Array.isArray(x.variants) && x.variants.every(validVariant))),
          ),
        ]),
    );
  if (!Object.keys(out).some((k) => k !== "version")) out.library = {};
  validateBackup(out);
  return out;
}
function dailyBackup(dir, data, now = new Date()) {
  const day = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  const name = "ANIKAI-auto-" + day + ".json";
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dest = path.join(dir, name);
  if (fs.existsSync(dest)) return { created: false };
  const text = JSON.stringify(portableBackup(data));
  if (Buffer.byteLength(text) > MAX_BACKUP)
    throw Error("Слишком большая копия");
  const tmp = path.join(dir, ".tmp-" + require("node:crypto").randomUUID());
  try {
    fs.writeFileSync(tmp, text, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, dest);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
  const names = fs
    .readdirSync(dir)
    .filter((n) => /^ANIKAI-auto-\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .sort()
    .reverse();
  for (const n of names.slice(7)) {
    try {
      fs.unlinkSync(path.join(dir, n));
    } catch {}
  }
  return { created: true };
}
function openStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS recovery (id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, payload TEXT NOT NULL)",
  );
  const write = db.prepare(
    "INSERT INTO kv(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  );
  const read = db.prepare("SELECT key,value FROM kv");
  // A single durable row avoids serializing the whole history on each tick.
  // Reads, exports and recovery points must all include the latest commit.
  db.exec("CREATE TABLE IF NOT EXISTS playback (slot INTEGER PRIMARY KEY CHECK(slot=1), title TEXT NOT NULL, payload TEXT NOT NULL)");
  const pending = db.prepare("SELECT title,payload FROM playback WHERE slot=1");
  const checkpoint = db.prepare("INSERT OR REPLACE INTO playback VALUES (1,?,?)");
  let budget = null;
  function withProgress(history, row) {
    return row ? { ...history, [row.title]: JSON.parse(row.payload) } : history;
  }
  function load() {
    const data = Object.fromEntries(read.all().map((r) => [r.key, JSON.parse(r.value)]));
    const row = pending.get();
    if (row) data.history = withProgress(data.history, row);
    return data;
  }
  const snapshot = () => {
    const data = load();
    const payload = JSON.stringify(
      Object.fromEntries(
        [...exportKeys]
          .filter((k) => Object.hasOwn(data, k))
          .map((k) => [k, data[k]]),
      ),
    );
    if (payload.length > MAX_BACKUP)
      throw Error("Слишком большая точка восстановления");
    db.prepare("INSERT INTO recovery(created,payload) VALUES (?,?)").run(
      new Date().toISOString(),
      payload,
    );
    db.exec(
      "DELETE FROM recovery WHERE id NOT IN (SELECT id FROM recovery ORDER BY id DESC LIMIT 3)",
    );
  };
  const transaction = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const readOne = db.prepare("SELECT value FROM kv WHERE key=?");
  const get = (key) => {
    const row = readOne.get(key);
    const data = row ? JSON.parse(row.value) : undefined;
    return key === "history" ? withProgress(data, pending.get()) : data;
  };
  function discardProgress() {
    budget = null;
    db.exec("DELETE FROM playback");
  }
  function saveProgress(row) {
    const id = row?.anime?.id;
    if ((!Number.isSafeInteger(id) && (typeof id !== "string" || !id.trim())) ||
        row.anime.demo || !Number.isFinite(row.time) || row.time < 0 ||
        !Number.isFinite(row.episode) || row.episode <= 0 ||
        typeof row.source !== "string" || !row.source)
      throw Error("Некорректная позиция просмотра");
    const title = String(id);
    const payload = encode("history", row);
    // The desktop app owns one writer per profile. Recalculate the size
    // allowance on title changes and after any full history replacement.
    if (budget?.title === title) {
      if (payload.length > budget.limit) throw Error("Слишком много данных");
      checkpoint.run(title, payload);
      return;
    }
    budget = transaction(() => {
      const history = get("history") || {};
      const size = encode("history", { ...history, [title]: row }).length;
      if (pending.get()) write.run("history", encode("history", history));
      checkpoint.run(title, payload);
      return { title, limit: MAX_KEY - size + payload.length };
    });
  }
  const oldSettings = get("settings");
  if (oldSettings && Object.hasOwn(oldSettings, "kodikLinks"))
    write.run("settings", encode("settings", oldSettings));
  return {
    load,
    get,
    saveProgress,
    mergeAnimeList(data) {
      const items = parseAnimeList(data);
      return transaction(() => {
        const result = mergeList(load().library || {}, items);
        if (result.added) {
          snapshot();
          write.run("library", encode("library", result.library));
        }
        return result;
      });
    },
    integrity() {
      try {
        return db.prepare("PRAGMA quick_check(1)").get()?.quick_check === "ok";
      } catch {
        return false;
      }
    },
    set(key, value) {
      const json = encode(key, value);
      if (key !== "history") {
        write.run(key, json);
        return;
      }
      transaction(() => {
        write.run(key, json);
        discardProgress();
      });
    },
    saveProviderState(sources, feeds) {
      const sourceJson = encode("sources", sources);
      if (
        !feeds ||
        typeof feeds !== "object" ||
        Array.isArray(feeds) ||
        Object.keys(feeds).length > 8
      )
        throw Error("Некорректные каталоги");
      return transaction(() => {
        const settings = get("settings") || {};
        const next = { ...settings, providerFeeds: feeds };
        const settingsJson = encode("settings", next);
        write.run("sources", sourceJson);
        write.run("settings", settingsJson);
        return true;
      });
    },
    restore(data) {
      const entries = validateBackup(data);
      return transaction(() => {
        const old = load();
        snapshot();
        for (let [k, v] of entries) {
          if (k === "history") discardProgress();
          if (k === "sources")
            v = encode(
              k,
              keepLocalSources(JSON.parse(v), old.sources, old.localMedia),
            );
          write.run(k, v);
        }
      });
    },
    recoveryPoints() {
      return db
        .prepare("SELECT id,created FROM recovery ORDER BY id DESC")
        .all();
    },
    restorePoint(id) {
      if (!Number.isSafeInteger(id) || id < 1)
        throw Error("Некорректная точка восстановления");
      return transaction(() => {
        const row = db
          .prepare("SELECT payload FROM recovery WHERE id=?")
          .get(id);
        if (!row) throw Error("Точка восстановления не найдена");
        const data = JSON.parse(row.payload);
        const entries = Object.entries(data).map(([k, v]) => [k, encode(k, v)]);
        snapshot();
        discardProgress();
        for (const k of exportKeys)
          db.prepare("DELETE FROM kv WHERE key=?").run(k);
        for (const [k, v] of entries) write.run(k, v);
        return true;
      });
    },
    close() {
      try {
        // Keep the original format on a clean exit, including for downgrades.
        if (pending.get()) transaction(() => {
          write.run("history", encode("history", get("history")));
          discardProgress();
        });
      } catch (error) {
        // A failed compaction leaves the committed checkpoint for the next launch.
        console.warn("Playback checkpoint retained", error.code || "SQLITE");
      } finally {
        db.close();
      }
    },
  };
}
module.exports = {
  openStore,
  validateBackup,
  keepLocalSources,
  exportAnimeList,
  parseAnimeList,
  mergeList,
  portableBackup,
  dailyBackup,
};
