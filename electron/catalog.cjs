const { selection, resolveSelection } = require("./categories.cjs");
const allowed = {
  order: new Set(["popularity", "ranked", "aired_on", "name"]),
  kind: new Set(["tv", "movie", "ova", "ona", "special", "tv_special"]),
  status: new Set(["ongoing", "released", "anons"]),
};
function query(input) {
  const p = new URLSearchParams({ page: "1", limit: "18", censored: "true" });
  if (!input || typeof input !== "object") return p;
  for (const k of ["page", "limit"]) {
    let n = Number(input[k]);
    if (Number.isInteger(n) && n >= 1)
      p.set(k, String(Math.min(n, k === "limit" ? 50 : 10000)));
  }
  for (const [k, v] of Object.entries(allowed))
    if (v.has(input[k])) p.set(k, input[k]);
  if (typeof input.search === "string" && input.search.trim())
    p.set("search", input.search.trim().slice(0, 200));
  if (/^\d{4}$/.test(input.season)) p.set("season", input.season);
  if (/^[1-9]\d{0,7}$/.test(String(input.studio)))
    p.set("studio", String(input.studio));
  if (/^[1-9]$/.test(String(input.score))) p.set("score", String(input.score));
  const { include, exclude } = selection(input);
  if (include.length === 1) p.set("genreKey", include[0]);
  else if (include.length) p.set("genreKeys", include.join(","));
  if (exclude.length) p.set("excludeGenreKeys", exclude.join(","));
  return p;
}
const cache = new Map(),
  pending = new Map();
let queue = Promise.resolve(),
  last = 0;
function request(path) {
  if (pending.has(path)) return pending.get(path);
  if (cache.has(path) && Date.now() - cache.get(path).at < 120000)
    return Promise.resolve(cache.get(path).data);
  let job = queue.then(async () => {
    let delay = Math.max(0, 1100 - (Date.now() - last));
    if (delay) await new Promise((r) => setTimeout(r, delay));
    last = Date.now();
    const res = await fetch("https://shikimori.io/api/" + path, {
      headers: {
        "User-Agent": "ANIKAI Desktop/7.0",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!res.ok) throw Error("Shikimori HTTP " + res.status);
    let data = await res.json();
    if (cache.size >= 100) cache.delete(cache.keys().next().value);
    cache.set(path, { at: Date.now(), data });
    return data;
  });
  queue = job.catch(() => {});
  pending.set(path, job);
  const done = () => pending.delete(path);
  job.then(done, done);
  return job;
}
async function catalog(input) {
  let p = query(input);
  const filters = Object.fromEntries(p);
  for (const k of ["genreKey", "genreKeys", "excludeGenreKeys"]) p.delete(k);
  const { include, exclude } = selection(filters);
  if (include.length || exclude.length) {
    const { positive, negative } = resolveSelection(
      filters,
      await request("genres"),
      "shiki",
    );
    p.set("genre", [...positive, ...negative.map((id) => "!" + id)].join(","));
  }
  let data = await request("animes?" + p);
  if (!Array.isArray(data)) throw Error("Некорректный ответ каталога");
  return data;
}
async function details(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw Error("Некорректный ID");
  let data = await request("animes/" + id);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("Некорректный ответ");
  return data;
}
async function related(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw Error("Некорректный ID");
  let data = await request("animes/" + id + "/related");
  if (!Array.isArray(data)) throw Error("Некорректный ответ связанных тайтлов");
  return data.slice(0, 100);
}
async function externalLinks(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw Error("Некорректный ID");
  return require("./provider-discovery.cjs").officialLinks(
    await request("animes/" + id + "/external_links"),
  );
}
async function studios() {
  const rows = await request("studios");
  return rows
    .filter(
      (s) =>
        Number.isSafeInteger(s.id) &&
        typeof s.name === "string" &&
        s.name.trim(),
    )
    .map(({ id, name }) => ({ id, name }));
}
module.exports = { studios, query, catalog, details, related, externalLinks };
