// Public API adapter; never scrapes pages or changes provider stream URLs.
const {
  selection,
  resolveSelection,
  excludeFromPage,
} = require("./categories.cjs");
const BASE = "https://aniliberty.top";
const TYPES = {
  tv: "TV",
  movie: "MOVIE",
  ova: "OVA",
  ona: "ONA",
  special: "SPECIAL",
  tv_special: "SPECIAL",
};
function params(q = {}) {
  const p = new URLSearchParams({
    page: String(Math.max(1, Math.min(10000, Math.floor(Number(q.page) || 1)))),
    limit: String(Math.max(1, Math.min(50, Math.floor(Number(q.limit) || 18)))),
  });
  if (typeof q.search === "string" && q.search.trim())
    p.set("f[search]", q.search.trim().slice(0, 200));
  if (Object.hasOwn(TYPES, q.kind)) p.set("f[types]", TYPES[q.kind]);
  if (/^\d{4}$/.test(q.season)) {
    p.set("f[years][from_year]", q.season);
    p.set("f[years][to_year]", q.season);
  }
  if (q.order === "popularity" || q.order === "ranked")
    p.set("f[sorting]", "RATING_DESC");
  if (q.order === "aired_on") p.set("f[sorting]", "YEAR_DESC");
  if (q.status === "ongoing" || q.status === "released")
    p.set(
      "f[publish_statuses]",
      q.status === "ongoing" ? "IS_ONGOING" : "IS_NOT_ONGOING",
    );
  if (q.status === "released")
    p.set("f[production_statuses]", "IS_NOT_IN_PRODUCTION");
  return p;
}
function safeUrl(s, base) {
  if (typeof s !== "string" || !s) return "";
  try {
    let u = base ? new URL(s, base) : new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}
function normalize(r) {
  if (
    !r ||
    !Number.isSafeInteger(r.id) ||
    r.id < 1 ||
    typeof r.name?.main !== "string"
  )
    throw Error("AniLiberty: неверный формат релиза");
  return {
    id: "libria-" + r.id,
    provider: "libria",
    providerId: r.id,
    playbackRestricted: !!(r.is_blocked_by_geo || r.is_blocked_by_copyrights),
    ...(Number.isSafeInteger(r.shikimori?.id) && r.shikimori.id > 0
      ? { shikimoriId: r.shikimori.id }
      : {}),
    russian: r.name.main,
    name: r.name.english || r.name.alternative || r.name.main,
    aired_on: Number.isInteger(r.year) ? String(r.year) : "",
    kind:
      Object.keys(TYPES).find((k) => TYPES[k] === r.type?.value) ||
      r.type?.value ||
      "",
    episodes:
      Number.isInteger(r.episodes_total) && r.episodes_total > 0
        ? r.episodes_total
        : 0,
    status:
      r.is_ongoing === true
        ? "ongoing"
        : r.is_ongoing === false && r.is_in_production === false
          ? "released"
          : "",
    completionVerified:
      r.is_ongoing === false &&
      r.is_in_production === false &&
      Number.isSafeInteger(r.episodes_total) &&
      r.episodes_total > 0 &&
      (!Array.isArray(r.episodes) ||
        new Set(
          r.episodes
            .map((e) => e?.ordinal)
            .filter(
              (n) => Number.isSafeInteger(n) && n >= 1 && n <= r.episodes_total,
            ),
        ).size === r.episodes_total),
    image: {
      original: safeUrl(
        r.poster?.optimized?.src || r.poster?.src || r.poster?.preview,
        BASE,
      ),
    },
    description: typeof r.description === "string" ? r.description : "",
    genres: Array.isArray(r.genres)
      ? r.genres
          .filter((g) => typeof g?.name === "string")
          .map((g) => ({ name: g.name }))
      : [],
  };
}
function timing(v) {
  return v &&
    typeof v.start === "number" &&
    typeof v.stop === "number" &&
    Number.isFinite(v.start) &&
    Number.isFinite(v.stop) &&
    v.start >= 0 &&
    v.stop > v.start
    ? { start: v.start, stop: v.stop }
    : null;
}
function episodeSources(r) {
  if (r?.is_blocked_by_geo || r?.is_blocked_by_copyrights) return [];
  let episodes = [];
  for (const e of Array.isArray(r.episodes) ? r.episodes : []) {
    if (
      !e ||
      !Number.isFinite(e.ordinal) ||
      e.ordinal <= 0 ||
      typeof e.id !== "string"
    )
      continue;
    let variants = [480, 720, 1080]
      .map((height) => ({ height, url: safeUrl(e["hls_" + height]) }))
      .filter((v) => v.url);
    episodes.push({
      ordinal: e.ordinal,
      name: typeof e.name === "string" ? e.name : "",
      sources: variants.length
        ? [
            {
              id: "libria-" + e.id,
              name: "AniLiberty · русская озвучка",
              type: "hls",
              url: variants.at(-1).url,
              variants,
              managed: true,
              studio: "AniLiberty",
              provider: "AniLiberty",
              opening: timing(e.opening),
              ending: timing(e.ending),
              timeline: "libria-" + e.id,
            },
          ]
        : [],
    });
  }
  return episodes.sort((a, b) => a.ordinal - b.ordinal);
}
function createLibria(fetcher = globalThis.fetch) {
  let queue = Promise.resolve(),
    last = 0;
  const cache = new Map(),
    pending = new Map();
  function request(route) {
    if (pending.has(route)) return pending.get(route);
    if (cache.has(route) && Date.now() - cache.get(route).at < 60000)
      return Promise.resolve(cache.get(route).value);
    let job = queue.then(async () => {
      let delay = Math.max(0, 350 - (Date.now() - last));
      if (delay) await new Promise((r) => setTimeout(r, delay));
      last = Date.now();
      const res = await fetcher(BASE + "/api/v1/" + route, {
        headers: {
          Accept: "application/json",
          "User-Agent": "ANIKAI Desktop/7.0",
        },
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      });
      if (!res.ok) throw Error("AniLiberty HTTP " + res.status);
      let value = await res.json();
      if (cache.size >= 80) cache.delete(cache.keys().next().value);
      cache.set(route, { value, at: Date.now() });
      return value;
    });
    queue = job.catch(() => {});
    pending.set(route, job);
    const done = () => pending.delete(route);
    job.then(done, done);
    return job;
  }
  return {
    async catalog(q = {}) {
      let p = params(q);
      let negative = [];
      const { include, exclude } = selection(q);
      if (include.length || exclude.length) {
        let ref = await request("anime/catalog/references/genres");
        const ids = resolveSelection(
          q,
          Array.isArray(ref) ? ref : ref?.data,
          "libria",
        );
        negative = ids.negative;
        if (ids.positive.length) p.set("f[genres]", ids.positive.join(","));
      }
      let r = await request("anime/catalog/releases?" + p);
      if (!Array.isArray(r?.data))
        throw Error("AniLiberty: неверный формат каталога");
      let list = excludeFromPage(r.data, negative).map(normalize);
      if (q.status === "released")
        list = list.filter(
          (a) => a.completionVerified && a.status === "released",
        );
      if (q.order === "name")
        list.sort((a, b) => a.russian.localeCompare(b.russian, "ru"));
      return {
        list,
        hasMore:
          Number(r.meta?.pagination?.current_page) <
          Number(r.meta?.pagination?.total_pages),
      };
    },
    async details(id) {
      if (!Number.isSafeInteger(id) || id < 1)
        throw Error("Неверный ID релиза");
      let r = await request("anime/releases/" + id);
      return { anime: normalize(r), episodes: episodeSources(r) };
    },
    async status() {
      await request("app/status");
      return true;
    },
  };
}
module.exports = { params, normalize, episodeSources, createLibria };
