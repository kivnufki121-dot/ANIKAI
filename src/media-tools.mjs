// User-authorized manifests, not a scraper. No tokens or provider impersonation.
export function range(v) {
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
export function safeHttps(v) {
  try {
    let u = new URL(v);
    return typeof v === "string" &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password
      ? u.href
      : "";
  } catch {
    return "";
  }
}
export function parseManifest(m) {
  if (
    m?.version !== 1 ||
    !Array.isArray(m.sources) ||
    !m.sources.length ||
    m.sources.length > 100
  )
    throw Error("Неверный формат манифеста (version: 1, sources: 1–100)");
  return m.sources.map((s, i) => {
    let name = String(s?.studio || "").trim(),
      provider = String(s?.provider || "").trim();
    if (
      !name ||
      !provider ||
      name.length > 80 ||
      provider.length > 80 ||
      !["hls", "file", "dash"].includes(s.type)
    )
      throw Error("Укажите студию, провайдер и тип hls/file/dash");
    let url = safeHttps(s.url),
      variants = [];
    if (s.variants !== undefined) {
      if (
        !Array.isArray(s.variants) ||
        s.variants.length > 10 ||
        s.type !== "hls"
      )
        throw Error("Некорректные варианты качества");
      for (let v of s.variants) {
        if (
          !Number.isInteger(v.height) ||
          v.height < 144 ||
          v.height > 4320 ||
          !safeHttps(v.url) ||
          variants.some((x) => x.height === v.height)
        )
          throw Error("Некорректный вариант качества");
        variants.push({ height: v.height, url: safeHttps(v.url) });
      }
      variants.sort((a, b) => a.height - b.height);
    }
    if (!url) url = variants.at(-1)?.url;
    if (!url) throw Error("Нужен HTTPS URL видеопотока");
    return {
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
      name: provider + " · " + name,
      studio: name,
      provider,
      type: s.type,
      url,
      variants,
      opening: range(s.opening),
      ending: range(s.ending),
      timeline:
        typeof s.timeline === "string" && s.timeline.length <= 80
          ? s.timeline
          : "",
      imported: true,
    };
  });
}
export function reserve(list, selected, tried) {
  return (
    list
      .filter((s) => s.id !== selected?.id && !tried.has(s.id))
      .sort(
        (a, b) =>
          Number(b.studio === selected?.studio && !!b.studio) -
          Number(a.studio === selected?.studio && !!a.studio),
      )[0] || null
  );
}
export function skipRange(s, t, duration) {
  if (!Number.isFinite(t) || !Number.isFinite(duration)) return null;
  for (let key of ["opening", "ending"]) {
    let r = range(s?.[key]);
    if (r && r.stop <= duration && t >= r.start && t < r.stop)
      return { ...r, key };
  }
  return null;
}
export function autoSkipMarker(r, settings, skipped = new Set()) {
  if (!r || !["opening", "ending"].includes(r.key)) return "";
  const enabled =
    r.key === "opening" ? !!settings?.autoSkip : !!settings?.autoSkipEnding;
  const marker = `${r.key}:${r.start}:${r.stop}`;
  return enabled && !skipped.has(marker) ? marker : "";
}

export function captionPreferences(value = {}, fallback = {}) {
  const pick = (key, allowed, defaultValue) =>
    allowed.includes(value?.[key])
      ? value[key]
      : allowed.includes(fallback?.[key])
        ? fallback[key]
        : defaultValue;
  return {
    size: pick("size", ["small", "normal", "large"], "normal"),
    color: pick("color", ["white", "yellow", "cyan"], "white"),
    background: pick(
      "background",
      ["transparent", "translucent", "solid"],
      "translucent",
    ),
  };
}

// A v2 manifest explicitly maps episode ordinals; no guessed season matches.
export function parseSeasonManifest(m) {
  if (m?.version === 1) return null;
  if (
    m?.version !== 2 ||
    typeof m.title !== "string" ||
    !m.title.trim() ||
    m.title.length > 200 ||
    !Array.isArray(m.episodes) ||
    !m.episodes.length ||
    m.episodes.length > 300
  )
    throw Error(
      "Неверный манифест сезона (version: 2, title, episodes: 1–300)",
    );
  const seen = new Set();
  let total = 0;
  return {
    title: m.title.trim(),
    episodes: m.episodes
      .map((e) => {
        let n = e?.ordinal;
        if (
          typeof n !== "number" ||
          !Number.isFinite(n) ||
          n <= 0 ||
          n > 10000 ||
          !/^\d+(?:\.\d{1,2})?$/.test(String(n)) ||
          seen.has(n)
        )
          throw Error("Повтор или неверный номер серии");
        seen.add(n);
        let list = parseManifest({ version: 1, sources: e.sources });
        total += list.length;
        if (total > 1000) throw Error("Максимум 1000 источников на сезон");
        return { ordinal: n, sources: list };
      })
      .sort((a, b) => a.ordinal - b.ordinal),
  };
}
export function mergeSources(old, incoming) {
  const result = [...old];
  let added = 0;
  for (const s of incoming) {
    if (
      result.some(
        (x) =>
          x.type === s.type &&
          x.url === s.url &&
          x.studio === s.studio &&
          x.provider === s.provider &&
          JSON.stringify(x.variants || []) === JSON.stringify(s.variants || []),
      )
    )
      continue;
    result.push(s);
    added++;
  }
  return { list: result, added };
}
export function availableEpisodes(remote, local, id) {
  const result = new Map(remote.map((e) => [e.ordinal, e]));
  const prefix = String(id) + ":";
  for (const [k, v] of Object.entries(local)) {
    if (!k.startsWith(prefix) || !Array.isArray(v) || !v.length) continue;
    const raw = k.slice(prefix.length),
      n = Number(raw);
    if (
      !/^\d+(?:\.\d{1,2})?$/.test(raw) ||
      n <= 0 ||
      n > 10000 ||
      result.has(n)
    )
      continue;
    result.set(n, { ordinal: n, name: "Локальный источник", sources: [] });
  }
  return [...result.values()].sort((a, b) => a.ordinal - b.ordinal);
}

// Local, explainable recommendations. No fabricated genres, scores or release dates.
export const libraryStatuses = [
  "Смотрю",
  "Просмотрено",
  "Запланировано",
  "Отложено",
  "Брошено",
];
const validAnime = (a) =>
  a &&
  typeof a === "object" &&
  a.id != null &&
  typeof (a.russian || a.name) === "string" &&
  !a.demo;
const genreNames = (a) => [
  ...new Set(
    (Array.isArray(a?.genres) ? a.genres : [])
      .map((g) =>
        String(g?.russian || g?.name || "")
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean),
  ),
];
export function libraryItems(
  library,
  history,
  filter = "all",
  sort = "recent",
) {
  let rows = Object.values(library || {}).filter(
    (x) => validAnime(x?.anime) && libraryStatuses.includes(x.status),
  );
  if (filter !== "all") rows = rows.filter((x) => x.status === filter);
  return rows.sort((a, b) => {
    if (sort === "rating")
      return (
        (Number(b.rating) || 0) - (Number(a.rating) || 0) ||
        String(a.anime.russian || a.anime.name).localeCompare(
          String(b.anime.russian || b.anime.name),
          "ru",
        )
      );
    if (sort === "name")
      return String(a.anime.russian || a.anime.name).localeCompare(
        String(b.anime.russian || b.anime.name),
        "ru",
      );
    return (
      Math.max(
        Number(b.updated) || 0,
        Number(history?.[b.anime.id]?.updated) || 0,
      ) -
      Math.max(
        Number(a.updated) || 0,
        Number(history?.[a.anime.id]?.updated) || 0,
      )
    );
  });
}
export function recommend(
  candidates,
  { favorites = {}, library = {}, history = {}, links = {} } = {},
  limit = 24,
) {
  const excluded = new Set(),
    weights = new Map(),
    evidence = new Map();
  const add = (a, w) => {
    if (!validAnime(a)) return;
    let id = String(a.id);
    for (const alias of sourceTitleIds(a, links)) excluded.add(alias);
    if (w > 0 && (!evidence.has(id) || evidence.get(id).weight < w))
      evidence.set(id, { anime: a, weight: w });
  };
  for (const a of Object.values(favorites)) add(a, 3);
  for (const x of Object.values(history)) add(x?.anime, 1);
  for (const x of Object.values(library))
    add(
      x?.anime,
      x?.status === "Брошено" || (x?.rating > 0 && x.rating <= 4)
        ? 0
        : x?.rating >= 8
          ? 4
          : x?.status === "Просмотрено" || x?.status === "Смотрю"
            ? 2
            : 0,
    );
  for (const x of Object.values(library))
    if (x?.status === "Брошено" || (x?.rating > 0 && x.rating <= 4))
      evidence.delete(String(x?.anime?.id));
  for (const { anime, weight } of evidence.values())
    for (const g of genreNames(anime))
      weights.set(g, (weights.get(g) || 0) + weight);
  const seen = new Set(),
    result = [];
  for (const a of candidates || []) {
    if (!validAnime(a)) continue;
    let id = String(a.id);
    const aliases = sourceTitleIds(a, links);
    if (aliases.some((x) => excluded.has(x) || seen.has(x))) continue;
    for (const x of aliases) seen.add(x);
    let shared = genreNames(a)
      .filter((g) => weights.has(g))
      .sort((x, y) => weights.get(y) - weights.get(x));
    let affinity = shared.reduce((n, g) => n + weights.get(g), 0);
    let rating =
      !a.local && Number.isFinite(Number(a.score))
        ? Math.max(0, Math.min(10, Number(a.score)))
        : 0;
    let reason = shared.length
      ? "Общие жанры: " + shared.slice(0, 3).join(", ")
      : "Подборка каталога · пока нет совпадений по жанрам";
    result.push({
      ...a,
      recommendationReason: reason,
      affinity,
      rankRating: rating,
    });
  }
  return result
    .sort((a, b) => b.affinity - a.affinity || b.rankRating - a.rankRating)
    .slice(0, limit);
}

// User-controlled keyboard-layout suggestion, not automatic translation.
export function russianLayout(value) {
  const s = String(value || "").trim();
  if (!/^[a-zA-Z[\];',.\s]+$/.test(s) || !/[a-zA-Z]/.test(s)) return "";
  const from = "qwertyuiop[]asdfghjkl;'zxcvbnm,.";
  const to = "йцукенгшщзхъфывапролджэячсмитьбю";
  return [...s.toLowerCase()]
    .map((c) => {
      const i = from.indexOf(c);
      return i < 0 ? c : to[i];
    })
    .join("");
}
// Keep provider episodes independent of arrival order. IDs are provider-scoped.
export function combineEpisodes(...lists) {
  const groups = new Map();
  for (const list of lists)
    for (const e of list || []) {
      if (!Number.isFinite(e?.ordinal) || e.ordinal <= 0) continue;
      let g = groups.get(e.ordinal);
      if (!g) {
        g = { ordinal: e.ordinal, name: e.name || "", sources: [], embeds: [] };
        groups.set(e.ordinal, g);
      }
      for (const s of e.sources || [])
        if (s?.id && !g.sources.some((x) => x.id === s.id)) g.sources.push(s);
      for (const s of e.embeds || [])
        if (!g.embeds.some((x) => x.name === s.name && x.player === s.player))
          g.embeds.push(s);
    }
  return [...groups.values()].sort((a, b) => a.ordinal - b.ordinal);
}

// Catalogue manifests are user-authorized, exact external-ID mappings only.
export function parseProviderCatalogue(raw) {
  if (
    raw?.version !== 3 ||
    !Array.isArray(raw.titles) ||
    !raw.titles.length ||
    raw.titles.length > 100
  )
    throw Error("Формат: version 3, titles (1–100)");
  const result = Object.create(null),
    ids = new Set();
  let total = 0;
  for (const row of raw.titles) {
    const id = String(row?.animeId ?? "");
    if (!/^(?:[1-9]\d{0,8}|libria-[1-9]\d{0,8})$/.test(id) || ids.has(id))
      throw Error("Укажите уникальный ID Shikimori или libria-ID");
    ids.add(id);
    const season = parseSeasonManifest({
      version: 2,
      title: row.title,
      episodes: row.episodes,
    });
    for (const ep of season.episodes) {
      total += ep.sources.length;
      if (total > 3000) throw Error("Максимум 3000 потоков в каталоге");
      result[id + ":" + ep.ordinal] = ep.sources;
    }
    if (!season.episodes.length) throw Error("Пустой сезон");
  }
  return result;
}
export function dayKey(t) {
  const d = new Date(t);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
// Wall time, never distance jumped in media. Discontinuities (seek, suspend) do not count.
export function watchedDelta(previous, next) {
  if (
    !previous ||
    !next ||
    previous.id !== next.id ||
    !previous.playing ||
    !next.playing
  )
    return 0;
  let dt = (next.wall - previous.wall) / 1000,
    dm = next.media - previous.media;
  return Number.isFinite(dt) &&
    Number.isFinite(dm) &&
    dt > 0 &&
    dt <= 3 &&
    dm > 0 &&
    Math.abs(dm - dt * next.rate) < Math.max(0.5, dt * 0.35)
    ? dt
    : 0;
}
export function addWatch(stats, anime, studio, seconds, now = Date.now()) {
  if (
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > 3 ||
    !validAnime(anime)
  )
    return;
  const day = dayKey(now);
  stats.days ??= {};
  stats.genres ??= {};
  stats.studios ??= {};
  stats.total = (Number(stats.total) || 0) + seconds;
  stats.days[day] = (Number(stats.days[day]) || 0) + seconds;
  for (const g of genreNames(anime))
    if (!["__proto__", "constructor", "prototype"].includes(g))
      stats.genres[g] = (Number(stats.genres[g]) || 0) + seconds;
  if (
    typeof studio === "string" &&
    studio.trim() &&
    !["__proto__", "constructor", "prototype"].includes(studio)
  )
    stats.studios[studio.slice(0, 80)] =
      (Number(stats.studios[studio.slice(0, 80)]) || 0) + seconds;
  const y = day.slice(0, 4);
  if (!stats.years || typeof stats.years !== "object") stats.years = {};
  if (!stats.years[y] || typeof stats.years[y] !== "object") {
    stats.years[y] = {
      total:
        Object.entries(stats.days)
          .filter(([k]) => k.startsWith(y + "-"))
          .reduce((n, [, v]) => n + Number(v || 0), 0) - seconds,
      genres: {},
      studios: {},
    };
  }
  const bucket = stats.years[y];
  bucket.total = (Number(bucket.total) || 0) + seconds;
  for (const [field, items] of [
    ["genres", genreNames(anime)],
    ["studios", [studio]],
  ]) {
    if (!bucket[field] || typeof bucket[field] !== "object") bucket[field] = {};
    for (const name of items)
      if (
        typeof name === "string" &&
        name.trim() &&
        !["__proto__", "prototype", "constructor"].includes(name)
      ) {
        const key = name.slice(0, 80);
        bucket[field][key] = (Number(bucket[field][key]) || 0) + seconds;
      }
  }
  // A bounded 366-day calendar; total time remains cumulative.
  for (const k of Object.keys(stats.days).sort().slice(0, -366))
    delete stats.days[k];
}
export function seasonRelations(rows) {
  if (!Array.isArray(rows)) throw Error("Некорректный ответ связанных тайтлов");
  const seen = new Set();
  return rows.flatMap((r) => {
    let a = r?.anime;
    if (
      !Number.isSafeInteger(a?.id) ||
      a.id < 1 ||
      seen.has(a.id) ||
      typeof (a.russian || a.name) !== "string"
    )
      return [];
    seen.add(a.id);
    return [
      {
        anime: a,
        relation: String(
          r.relation_russian || r.relation || "Связанный тайтл",
        ).slice(0, 100),
        kind: String(r.relation || ""),
      },
    ];
  });
}

// A confirmed one-to-one pairing is kept separately from title/season metadata.
export function rememberLink(links, shiki, libria) {
  if (
    !Number.isSafeInteger(shiki) ||
    shiki < 1 ||
    !Number.isSafeInteger(libria) ||
    libria < 1
  )
    return false;
  const a = String(shiki),
    b = "libria-" + libria;
  if (
    (links[a] && links[a] !== b) ||
    Object.entries(links).some(([k, v]) => k !== a && v === b)
  )
    return false;
  links[a] = b;
  return true;
}
export function sourceTitleIds(anime, links = {}) {
  const id = String(anime?.id ?? "");
  let out = [id];
  if (/^[1-9]\d{0,8}$/.test(id)) {
    if (Array.isArray(anime?.matchedLibria) && anime.matchedLibria.length > 0) {
      return [
        id,
        ...new Set(
          anime.matchedLibria
            .filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 999999999)
            .slice(0, 4)
            .map((n) => "libria-" + n),
        ),
      ];
    }
    const b = links[id];
    if (
      /^libria-[1-9]\d{0,8}$/.test(b || "") &&
      Object.values(links).filter((x) => x === b).length === 1
    )
      out.push(b);
  } else if (/^libria-[1-9]\d{0,8}$/.test(id)) {
    if (
      Number.isSafeInteger(anime?.shikimoriId) &&
      anime.shikimoriId > 0 &&
      anime.shikimoriId <= 999999999
    )
      return [id, String(anime.shikimoriId)];
    let keys = Object.keys(links).filter(
      (k) => /^[1-9]\d{0,8}$/.test(k) && links[k] === id,
    );
    if (keys.length === 1) out.push(keys[0]);
  }
  return out;
}
export function sourcesForEpisode(local, ids, ordinal, remote = []) {
  let list = [];
  for (const s of [
    ...remote,
    ...ids.flatMap((id) => local[id + ":" + ordinal] || []),
  ]) {
    if (!s?.id || list.some((x) => x.id === s.id)) continue;
    list = mergeSources(list, [s]).list;
  }
  return list;
}

// Keep only sources that belong to the already matched title and episode and
// whose bounded probe classified the stream as reachable. The caller supplies
// the episode-scoped list, so this helper never broadens a match to another
// title, season, or episode.
export function verifiedAlternatives(sources, checks) {
  if (!Array.isArray(sources) || !Array.isArray(checks)) return [];
  const reachable = new Set(
    checks
      .filter((check) => check?.state === "reachable" && typeof check.id === "string")
      .map((check) => check.id),
  );
  return sources.filter((source) => reachable.has(source?.id));
}
export function episodesForIds(remote, local, ids) {
  return ids.reduce(
    (result, id) => availableEpisodes(result, local, id),
    remote,
  );
}
// Replace only a selected feed's rows; keep local/manual entries intact, and keep IDs
// for unchanged sources so history and preferences still resolve after refresh.
export function replaceProviderFeed(existing, mapped, feed) {
  if (!/^[a-f0-9]{64}$/.test(feed)) throw Error("Некорректный ID каталога");
  const out = Object.create(null);
  let count = 0;
  for (const [k, list] of Object.entries(existing))
    if (Array.isArray(list)) {
      let kept = list.filter((x) => x.feed !== feed);
      if (kept.length) out[k] = kept;
    }
  for (const [k, list] of Object.entries(mapped)) {
    let old = (existing[k] || []).filter((s) => s.feed === feed);
    let next = list.map((s) => {
      let same = old.find(
        (x) =>
          x.url === s.url &&
          x.studio === s.studio &&
          x.provider === s.provider &&
          x.type === s.type &&
          JSON.stringify(x.variants || []) === JSON.stringify(s.variants || []),
      );
      return { ...s, id: same?.id || s.id, feed };
    });
    let unique = mergeSources([], next).list;
    out[k] = [...(out[k] || []), ...unique];
    count += unique.length;
  }
  return { sources: out, count };
}

// One bounded retry per source activation; never retry known client/access errors.
export function reconnectDelay({
  reason,
  status,
  attempt,
  enabled,
  remote,
  playing,
}) {
  if (!enabled || !remote || !playing || attempt !== 0) return null;
  if (reason === "stall") return 2000;
  if (reason !== "network") return null;
  if (
    status != null &&
    status !== 0 &&
    status !== 408 &&
    !(Number.isInteger(status) && status >= 500 && status <= 599)
  )
    return null;
  return 2000;
}

const dashNetworkCodes = new Set([11, 12, 17, 25, 26, 27, 28, 29]);
export function dashNetworkStatus(event) {
  const error = event?.error;
  if (!error || !dashNetworkCodes.has(error.code)) return null;
  const response = error.data?.response,
    status = response?.status ?? response?.statusCode;
  if (status == null) return undefined;
  return Number.isInteger(status) ? status : null;
}

// Keep the old history envelope for compatibility with existing libraries and backups.
export function episodeRecord(row, ordinal) {
  const ep = row?.episodes?.[String(ordinal)];
  if (ep && typeof ep === "object" && !Array.isArray(ep)) return ep;
  if (
    row?.episode === ordinal &&
    typeof row.source === "string" &&
    Number.isFinite(row.time) &&
    row.time >= 0
  )
    return {
      watched: false,
      positions: [
        { source: row.source, time: row.time, updated: row.updated || 0 },
      ],
    };
  return { watched: false, positions: [] };
}
export function episodePosition(row, ordinal, source) {
  if (!source?.id) return null;
  const ep = episodeRecord(row, ordinal),
    positions = Array.isArray(ep.positions) ? ep.positions : [];
  const valid = (p) => p && Number.isFinite(p.time) && p.time >= 0;
  return (
    positions.find((p) => valid(p) && p.source === source.id) ||
    positions.find(
      (p) => valid(p) && source.timeline && p.timeline === source.timeline,
    ) ||
    null
  );
}
export function writeEpisode(
  row,
  anime,
  ordinal,
  source,
  time,
  watched,
  now = Date.now(),
) {
  const episodes = { ...(row?.episodes || {}) };
  if (row?.episode != null && !Object.hasOwn(episodes, String(row.episode)))
    episodes[String(row.episode)] = episodeRecord(row, row.episode);
  const previous = episodeRecord(row, ordinal),
    positions = Array.isArray(previous.positions)
      ? previous.positions.filter((p) => p && typeof p.source === "string")
      : [];
  const next = {
    watched: watched ?? !!previous.watched,
    positions: positions.slice(),
  };
  if (source?.id && Number.isFinite(time) && time >= 0) {
    next.positions = [
      {
        source: source.id,
        time,
        timeline: source.timeline || undefined,
        updated: now,
      },
      ...positions.filter((p) => p.source !== source.id),
    ].slice(0, 12);
  }
  episodes[String(ordinal)] = next;
  const base = { ...row, anime, episodes, updated: now };
  return source?.id && Number.isFinite(time)
    ? { ...base, episode: ordinal, time, source: source.id }
    : {
        ...base,
        episode: row?.episode ?? ordinal,
        time: row?.time ?? 0,
        source: row?.source ?? "",
      };
}
export function relationGroups(rows) {
  const list = seasonRelations(rows);
  const sort = (a, b) =>
    String(a.anime.aired_on || "9999").localeCompare(
      String(b.anime.aired_on || "9999"),
    ) || a.anime.id - b.anime.id;
  const is = (r, k) => r.kind.toLowerCase() === k;
  return {
    before: list.filter((r) => is(r, "prequel")).sort(sort),
    after: list.filter((r) => is(r, "sequel")).sort(sort),
    other: list.filter((r) => !is(r, "prequel") && !is(r, "sequel")).sort(sort),
  };
}
// Walk only unambiguous explicit prequel/sequel links. Never infer canon from dates.
export async function traceSeasonChain(
  anime,
  first,
  fetchRelated,
  { maxSteps = 8, isCurrent = () => true, verifyReciprocal = false } = {},
) {
  const center = Number.isSafeInteger(anime?.id)
    ? anime.id
    : anime?.shikimoriId;
  if (!Number.isSafeInteger(center) || center < 1)
    throw Error("Missing season ID");
  const visited = new Set([center]),
    before = [],
    after = [],
    notes = [];
  let budget = Math.max(0, Math.min(12, maxSteps));
  for (const direction of ["before", "after"]) {
    let groups = first,
      previous = center;
    const out = direction === "before" ? before : after;
    while (isCurrent()) {
      const candidates = groups[direction];
      if (!candidates.length) break;
      if (candidates.length !== 1) {
        notes.push(
          "Разветвление: " +
            (direction === "before" ? "до" : "после") +
            " текущей части",
        );
        break;
      }
      const item = candidates[0].anime;
      if (visited.has(item.id)) {
        notes.push("Обнаружена циклическая связь");
        break;
      }
      if (budget <= 0) {
        notes.push("Достигнут предел проверки цепочки");
        break;
      }
      budget--;
      let next;
      try {
        next = relationGroups(await fetchRelated(item.id));
      } catch {
        if (!verifyReciprocal) out.push(item);
        notes.push("Часть связей недоступна");
        break;
      }
      if (!isCurrent()) break;
      if (
        verifyReciprocal &&
        !next[direction === "before" ? "after" : "before"].some(
          (x) => x.anime.id === previous,
        )
      ) {
        notes.push("Нет обратного подтверждения связи");
        break;
      }
      visited.add(item.id);
      out.push(item);
      previous = item.id;
      groups = next;
    }
  }
  return { before: before.reverse(), after, notes: [...new Set(notes)] };
}

// Diagnostics contain only fixed categories and numeric observations, never URLs or raw errors.
export const appVersion = "8.6.0";
const diagnosticCodes = new Set([
  "OK",
  "DNS",
  "TLS",
  "TIMEOUT",
  "NETWORK",
  "INVALID_RESPONSE",
  "INVALID_JSON",
  "NO_RELEASES",
  "NO_STREAMS",
  "EPISODES_AVAILABLE",
  "ECONNREFUSED",
  "ECONNRESET",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);
const validCode = (x) =>
  diagnosticCodes.has(x) ||
  /^HTTP_[1-5][0-9]{2}$/.test(typeof x === "string" ? x : "")
    ? x
    : "UNKNOWN";
const finiteNumber = (x, max = 1e9) =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max
    ? Math.round(x)
    : null;
const flag = (x) => (typeof x === "boolean" ? x : null);
export function diagnosticReport({
  runtime,
  network,
  episodes,
  player,
  evidence,
  events,
  provider,
} = {}) {
  const p = player || {},
    e = evidence || {},
    r = runtime || {};
  const allowedEvents = new Set([
    "reconnect-scheduled",
    "reconnect-attempt",
    "reconnect-cancelled-progress",
    "stall-timeout",
    "reserve-selected",
    "manual-retry",
    "lower-quality",
    "source-selected",
    "manifest-parsed",
    "segment-buffered",
    "hls-unsupported",
    "hls-error",
    "dash-unavailable",
    "dash-error",
    "dash-init",
    "track-enumeration-failed",
    "video-progress",
    "playing",
    "episode-check-failed",
    "libria-unavailable",
    "shiki-unavailable",
    "episode-request-failed",
    "completed",
    "media-error-1",
    "media-error-2",
    "media-error-3",
    "media-error-4",
  ]);
  return {
    schema: 2,
    version: appVersion,
    createdAt: new Date().toISOString(),
    runtime: {
      platform: ["win32", "linux", "darwin"].includes(r.platform)
        ? r.platform
        : null,
      arch: ["x64", "arm64", "ia32"].includes(r.arch) ? r.arch : null,
      electron:
        typeof r.electron === "string" && /^\d+\.\d+\.\d+$/.test(r.electron)
          ? r.electron
          : null,
      sqlite: ["ok", "failed"].includes(r.sqlite) ? r.sqlite : "unchecked",
      gpuVideo: [
        "enabled",
        "enabled_on",
        "enabled_readback",
        "disabled_software",
        "disabled_off",
        "disabled_off_ok",
        "unavailable_software",
        "unavailable_off",
        "unavailable_off_ok",
        "software",
        "undefined",
      ].includes(r.gpuVideo)
        ? r.gpuVideo
        : null,
    },
    provider: ["all", "shiki", "libria", "local", "test"].includes(provider)
      ? provider
      : null,
    network: Array.isArray(network)
      ? network
          .slice(0, 2)
          .filter((n) => ["Shikimori", "AniLiberty"].includes(n?.name))
          .map((n) => ({
            name: n.name,
            code: validCode(n.code),
            http: finiteNumber(n.http, 599),
            ms: finiteNumber(n.ms),
          }))
      : [],
    episodes: episodes
      ? {
          code: validCode(episodes.code),
          count: finiteNumber(episodes.episodes),
          examined: finiteNumber(episodes.examined, 3),
          qualities: Array.isArray(episodes.qualities)
            ? episodes.qualities
                .filter((q) => Number.isInteger(q) && q > 0 && q <= 4320)
                .slice(0, 20)
            : [],
        }
      : null,
    player: {
      readyState: finiteNumber(p.readyState, 4),
      networkState: finiteNumber(p.networkState, 3),
      mediaError: finiteNumber(p.mediaError, 4),
      width: finiteNumber(p.width, 16384),
      height: finiteNumber(p.height, 16384),
      position: finiteNumber(p.position),
      hls: flag(p.hls),
      dash: flag(p.dash),
      fullscreen: flag(p.fullscreen),
      audioDecoded: flag(p.audioDecoded),
    },
    evidence: {
      manifest: flag(e.manifest),
      segment: flag(e.segment),
      decoded: flag(e.decoded),
      progress: flag(e.progress),
    },
    events: Array.isArray(events)
      ? events.slice(-50).map((x) => ({
          kind: [
            "api",
            "catalog",
            "playback",
            "hls",
            "dash",
            "source-check",
          ].includes(x?.kind)
            ? x.kind
            : "other",
          code: allowedEvents.has(x?.code) ? x.code : "other",
        }))
      : [],
  };
}

// Only physical letter/arrow/space codes are configurable; system shortcuts stay reserved.
export const defaultHotkeys = Object.freeze({
  play: "Space",
  fullscreen: "KeyF",
  mute: "KeyM",
  back: "ArrowLeft",
  forward: "ArrowRight",
  volumeUp: "ArrowUp",
  volumeDown: "ArrowDown",
  next: "KeyN",
});
export function validHotkey(code) {
  return (
    code === "" ||
    (typeof code === "string" &&
      /^(?:Space|Arrow(?:Left|Right|Up|Down)|Key[A-Z])$/.test(code))
  );
}
export function normalizeHotkeys(input) {
  const result = { ...defaultHotkeys };
  if (!input || typeof input !== "object" || Array.isArray(input))
    return result;
  for (const action of Object.keys(result))
    if (Object.hasOwn(input, action) && validHotkey(input[action]))
      result[action] = input[action];
  const codes = Object.values(result).filter(Boolean);
  return new Set(codes).size === codes.length ? result : { ...defaultHotkeys };
}
export function changeHotkey(input, action, code) {
  const result = normalizeHotkeys(input);
  if (
    !Object.hasOwn(result, action) ||
    !validHotkey(code) ||
    (code &&
      Object.entries(result).some(([a, k]) => a !== action && k === code))
  )
    return null;
  return { ...result, [action]: code };
}
export function hlsBufferProfile(profile) {
  return profile === "economy"
    ? {
        maxBufferLength: 15,
        maxMaxBufferLength: 30,
        backBufferLength: 10,
        maxBufferSize: 24_000_000,
      }
    : profile === "stable"
      ? {
          maxBufferLength: 45,
          maxMaxBufferLength: 90,
          backBufferLength: 30,
          maxBufferSize: 64_000_000,
        }
      : {
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          backBufferLength: 25,
          maxBufferSize: 48_000_000,
        };
}
export function nextPlayableEpisode(ordinals, current, hasSource) {
  const sorted = [...new Set(ordinals)]
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const next = sorted.find((n) => n > current);
  return next !== undefined && next <= current + 1 && hasSource(next)
    ? next
    : null;
}
export function previewKind(source, demo, enabled) {
  const u = source?.url || "";
  if (source?.type !== "file") return null;
  if (
    u.startsWith("anikai-media:") ||
    (demo && (u.startsWith("./") || u.startsWith("data:video/")))
  )
    return "local";
  if (enabled) {
    try {
      const url = new URL(u);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        /\.(?:mp4|webm|m4v|ogv)$/i.test(url.pathname)
      )
        return "remote";
    } catch {}
  }
  return null;
}

// Appearance settings are optional and backward-compatible with older backups.
export function appearancePrefs(settings = {}) {
  const s = settings || {};
  return {
    accent: [
      "violet",
      "ocean",
      "rose",
      "mint",
      "amber",
      "sakura",
      "slate",
    ].includes(s.accentTheme)
      ? s.accentTheme
      : "violet",
    density: ["normal", "compact", "large"].includes(s.cardDensity)
      ? s.cardDensity
      : "normal",
    banner: s.homeBanner !== false,
    resume: s.homeResume !== false,
    reduceMotion: s.reduceMotion === true,
  };
}
export function resumeCards(history, limit = 4) {
  return Object.values(history || {})
    .filter(
      (r) =>
        r?.anime?.id != null &&
        !r.anime.demo &&
        Number.isFinite(r.time) &&
        r.time >= 1 &&
        Number.isSafeInteger(r.episode) &&
        r.episode > 0 &&
        !r.episodes?.[r.episode]?.watched,
    )
    .sort((a, b) => (Number(b.updated) || 0) - (Number(a.updated) || 0))
    .slice(0, limit);
}

// Search normalized names locally; the original query is still sent to providers.
export function normalizedName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function titleMatches(anime, query) {
  const q = normalizedName(query);
  if (!q) return !String(query ?? "").trim();
  const names = [
    anime?.russian,
    anime?.name,
    anime?.english,
    anime?.japanese,
    ...(Array.isArray(anime?.synonyms) ? anime.synonyms : []),
  ]
    .flat()
    .filter((x) => typeof x === "string")
    .map(normalizedName);
  return names.some((n) => q.split(" ").every((t) => n.includes(t)));
}
export function trackedSeason(anime, favorites = {}, library = {}, links = {}) {
  const target = new Set(sourceTitleIds(anime, links));
  return [
    ...Object.values(favorites),
    ...Object.values(library)
      .filter((x) => !["Брошено", "Просмотрено"].includes(x?.status))
      .map((x) => x?.anime),
  ]
    .filter(validAnime)
    .some((a) => sourceTitleIds(a, links).some((id) => target.has(id)));
}
export function calendarItems(
  items,
  {
    personal = false,
    period = "all",
    favorites = {},
    library = {},
    links = {},
    now = Date.now(),
  } = {},
) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + (period === "today" ? 1 : 7));
  return (Array.isArray(items) ? items : [])
    .filter((x) => {
      const t = Date.parse(x?.at);
      return (
        validAnime(x?.anime) &&
        Number.isFinite(t) &&
        (!personal || trackedSeason(x.anime, favorites, library, links)) &&
        (!["today", "week"].includes(period) ||
          (t >= start.getTime() && t < end.getTime()))
      );
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
export function activitySummary(stats = {}, now = Date.now()) {
  let week = 0,
    month = 0,
    active = 0;
  const day = new Date(now);
  for (let i = 0; i < 30; i++) {
    const d = new Date(day);
    d.setDate(d.getDate() - i);
    const raw = Number(stats.days?.[dayKey(d)]),
      n = Number.isFinite(raw) && raw > 0 ? raw : 0;
    month += n;
    if (i < 7) week += n;
    if (n > 0) active++;
  }
  return { week, month, active };
}

// Dynamic collections use the current library and actual recorded progress.
export function smartLibrary(
  rows,
  history = {},
  mode = "all",
  favorites = {},
  links = {},
) {
  return rows.filter((x) => {
    const ids = sourceTitleIds(x.anime, links),
      records = ids.map((id) => history[id]).filter(Boolean);
    const started = records.some(
      (r) =>
        Number(r.time) > 0 ||
        Object.values(r.episodes || {}).some(
          (e) =>
            e?.watched ||
            (Array.isArray(e?.positions) &&
              e.positions.some((p) => Number(p?.time) > 0)),
        ),
    );
    if (mode === "unstarted") return !started && x.status === "Запланировано";
    if (mode === "active") return x.status === "Смотрю" && started;
    if (mode === "top") return Number(x.rating) >= 8;
    if (mode === "favorite")
      return ids.some((id) => Object.hasOwn(favorites, id));
    return true;
  });
}
export function filteredHistory(
  history,
  mode = "all",
  days = "all",
  now = Date.now(),
) {
  const cutoff = now - Number(days) * 86400000;
  return Object.values(history || {})
    .filter(
      (r) =>
        validAnime(r?.anime) &&
        (!["7", "30"].includes(days) || Number(r.updated) >= cutoff) &&
        (mode === "all" ||
          (mode === "unfinished" &&
            Number(r.time) >= 1 &&
            !episodeRecord(r, r.episode).watched) ||
          (mode === "watched" &&
            Object.values(r.episodes || {}).some((e) => e?.watched))),
    )
    .sort((a, b) => (Number(b.updated) || 0) - (Number(a.updated) || 0));
}

// A released season is distinct from a watched season. Missing or contradictory metadata is excluded.
export function completedTitle(a) {
  if (!a || a.status !== "released") return false;
  if (a.provider === "libria" || String(a.id).startsWith("libria-"))
    return a.completionVerified === true;
  return !(
    Number(a.episodes) > 0 &&
    Number(a.episodes_aired) > 0 &&
    Number(a.episodes_aired) < Number(a.episodes)
  );
}
export function hlsPreviewURL(source) {
  if (source?.type !== "hls") return "";
  const list = [...(Array.isArray(source.variants) ? source.variants : [])]
    .sort((a, b) => a.height - b.height)
    .map((x) => x.url)
    .concat(source.url || "");
  for (const value of list)
    try {
      const u = new URL(value);
      if (u.protocol === "https:" && !u.username && !u.password) return u.href;
    } catch {}
  return "";
}
export const avatarPresets = ["sakura", "moon", "fox", "star", "wave", "cat"];
export function personalImage(value, max = 1600000) {
  return typeof value === "string" &&
    value.length <= max &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
    ? value
    : "";
}
export function personalAppearance(settings = {}) {
  return {
    wallpaper: personalImage(settings.wallpaperImage),
    avatar: personalImage(settings.avatarImage, 300000),
    preset: avatarPresets.includes(settings.avatarPreset)
      ? settings.avatarPreset
      : "sakura",
    dim: Number.isFinite(settings.wallpaperDim)
      ? Math.max(20, Math.min(90, settings.wallpaperDim))
      : 55,
    style: settings.animeStyle !== false,
  };
}

// Reset the bounded reconnect budget only after uninterrupted forward playback.
export function stablePlaybackSample(
  previous,
  { wall, media, rate = 1, playing },
) {
  if (!playing || ![wall, media, rate].every(Number.isFinite) || rate <= 0)
    return null;
  if (!previous) return { wall, media, seconds: 0 };
  const dt = (wall - previous.wall) / 1000,
    dm = media - previous.media;
  const seconds =
    dt > 0 &&
    dt <= 2 &&
    dm > 0 &&
    Math.abs(dm - dt * rate) <= Math.max(0.35, dt * rate * 0.6)
      ? previous.seconds + dt
      : 0;
  return { wall, media, seconds };
}
export function seekBy(position, duration, delta) {
  return [position, duration, delta].every(Number.isFinite) && duration > 0
    ? Math.max(0, Math.min(duration, position + delta))
    : null;
}
export function formatMediaTime(value) {
  if (!Number.isFinite(value) || value < 0) return "—";
  const seconds = Math.floor(value),
    hours = Math.floor(seconds / 3600),
    minutes = Math.floor(seconds / 60) % 60,
    tail = String(seconds % 60).padStart(2, "0");
  return hours
    ? hours + ":" + String(minutes).padStart(2, "0") + ":" + tail
    : minutes + ":" + tail;
}
export function bufferedAhead(ranges, position) {
  if (!Number.isFinite(position)) return 0;
  try {
    for (let i = 0; i < ranges.length; i++)
      if (ranges.start(i) <= position && ranges.end(i) >= position)
        return Math.max(0, ranges.end(i) - position);
  } catch {}
  return 0;
}

// Next Generation preferences are additive; existing RC3 profiles remain readable.
export function nextPrefs(s = {}) {
  const cap = [0, 360, 480, 720, 1080, 1440, 2160].includes(s.autoQualityCap)
    ? s.autoQualityCap
    : 0;
  return {
    cap,
    lowPower: s.lowPower === true,
    carryPosition: s.carryPosition === true,
    theater: s.theaterMode === true,
    opacity: Number.isFinite(s.panelOpacity)
      ? Math.max(75, Math.min(100, s.panelOpacity))
      : 94,
    nickname:
      typeof s.profileNickname === "string"
        ? s.profileNickname.trim().slice(0, 40)
        : "",
    cover: personalImage(s.profileCoverImage),
  };
}
export function variantFor(variants, requested = 0, cap = 0) {
  const ordered = (Array.isArray(variants) ? variants : [])
    .filter((v) => Number.isFinite(v?.height) && v.height > 0)
    .sort((a, b) => a.height - b.height);
  const target = requested > 0 ? requested : cap;
  return target > 0
    ? ordered.filter((v) => v.height <= target).at(-1) || ordered[0]
    : ordered.at(-1);
}
// HLS.js caps by level index; never allow a higher level past the first over-limit one.
export function hlsCapIndex(levels, cap) {
  if (!cap || !Array.isArray(levels) || !levels.length) return -1;
  const first = levels.findIndex(
    (l) => !Number.isFinite(l?.height) || l.height <= 0 || l.height > cap,
  );
  return first < 0 ? -1 : Math.max(0, first - 1);
}
export function lowerHeightIndex(levels, height) {
  let best = -1;
  for (let i = 0; i < (levels || []).length; i++) {
    const h = levels[i]?.height;
    if (h > 0 && h < height && (best < 0 || h > levels[best].height)) best = i;
  }
  return best;
}
export function switchPosition({
  oldSource,
  newSource,
  currentTime,
  saved,
  watched,
  carry,
}) {
  if (!newSource) return 0;
  const now =
    Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
  if (oldSource?.timeline && oldSource.timeline === newSource.timeline)
    return now;
  if (watched) return 0;
  if (Number.isFinite(saved) && saved >= 0) return saved;
  if (
    carry &&
    oldSource &&
    !(
      oldSource.timeline &&
      newSource.timeline &&
      oldSource.timeline !== newSource.timeline
    )
  )
    return now;
  return 0;
}
export function profileAchievements(history = {}, favorites = {}, stats = {}) {
  const watched = Object.values(history || {}).reduce(
    (sum, r) =>
      sum +
      Object.values(r?.episodes || {}).filter((e) => e?.watched === true)
        .length,
    0,
  );
  const seconds = Number.isFinite(stats.total) ? Math.max(0, stats.total) : 0;
  return [
    { name: "Первый шаг", value: watched, target: 1 },
    { name: "Аниме-марафон", value: watched, target: 25 },
    { name: "Киноман", value: Math.floor(seconds / 3600), target: 10 },
    {
      name: "Коллекционер",
      value: Object.keys(favorites || {}).length,
      target: 10,
    },
  ];
}
export function countdownLabel(at, now = Date.now()) {
  const ms = new Date(at).getTime() - now;
  if (!Number.isFinite(ms)) return "";
  if (ms <= 0) return "Время по расписанию прошло";
  const min = Math.ceil(ms / 60000),
    day = Math.floor(min / 1440),
    hour = Math.floor((min % 1440) / 60);
  return (
    "По расписанию через " +
    (day ? day + " д. " : "") +
    (hour ? hour + " ч. " : "") +
    (min % 60) +
    " мин."
  );
}
export function personalGif(value, max = 1400000) {
  return typeof value === "string" &&
    value.length <= max &&
    /^data:image\/gif;base64,R0lGOD(?:dh|lh)[A-Za-z0-9+/]*={0,2}$/.test(value)
    ? value
    : "";
}

export function studioNames(a) {
  return [
    ...new Set(
      (Array.isArray(a?.studios) ? a.studios : [])
        .map((x) => (typeof x === "string" ? x : x?.name))
        .filter((x) => typeof x === "string" && x.trim())
        .map((x) => x.trim().slice(0, 100)),
    ),
  ];
}

// Fixed metadata for offline browsing. Only compare stable IDs to select artwork.
export const offlineTitles = [
  {
    id: 16498,
    japanese: ["進撃の巨人"],
    russian: "Атака титанов",
    name: "Shingeki no Kyojin",
    aired_on: "2013-04-07",
    kind: "tv",
    status: "released",
    episodes: 25,
    duration: 24,
    score: 8.58,
    studios: [{ name: "Wit Studio" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Драма", name: "Drama", key: "drama" },
      { russian: "Военное", name: "Military", key: "military" },
      { russian: "Триллер", name: "Thriller", key: "thriller" },
    ],
    english: ["Attack on Titan"],
    local: true,
  },
  {
    id: 1535,
    japanese: ["デスノート"],
    russian: "Тетрадь смерти",
    name: "Death Note",
    aired_on: "2006-10-04",
    kind: "tv",
    status: "released",
    episodes: 37,
    duration: 23,
    score: 8.62,
    studios: [{ name: "Madhouse" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      {
        russian: "Сверхъестественное",
        name: "Supernatural",
        key: "supernatural",
      },
      {
        russian: "Психологическое",
        name: "Psychological",
        key: "psychological",
      },
      { russian: "Триллер", name: "Thriller", key: "thriller" },
    ],
    english: ["Death Note"],
    local: true,
  },
  {
    id: 5114,
    japanese: ["鋼の錬金術師 FULLMETAL ALCHEMIST"],
    russian: "Стальной алхимик: Братство",
    name: "Fullmetal Alchemist: Brotherhood",
    aired_on: "2009-04-05",
    kind: "tv",
    status: "released",
    episodes: 64,
    duration: 24,
    score: 9.11,
    studios: [{ name: "Bones" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Драма", name: "Drama", key: "drama" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
      { russian: "Военное", name: "Military", key: "military" },
    ],
    english: ["Fullmetal Alchemist: Brotherhood"],
    local: true,
  },
  {
    id: 38000,
    japanese: ["鬼滅の刃"],
    russian: "Клинок, рассекающий демонов",
    name: "Kimetsu no Yaiba",
    aired_on: "2019-04-06",
    kind: "tv",
    status: "released",
    episodes: 26,
    duration: 23,
    score: 8.39,
    studios: [{ name: "ufotable" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
      { russian: "Исторический", name: "Historical", key: "historical" },
    ],
    english: ["Demon Slayer: Kimetsu no Yaiba"],
    local: true,
  },
  {
    id: 40748,
    japanese: ["呪術廻戦"],
    russian: "Магическая битва",
    name: "Jujutsu Kaisen",
    aired_on: "2020-10-03",
    kind: "tv",
    status: "released",
    episodes: 24,
    duration: 23,
    score: 8.48,
    studios: [{ name: "MAPPA" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Школа", name: "School", key: "school" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
    ],
    english: ["Jujutsu Kaisen"],
    local: true,
  },
  {
    id: 52991,
    japanese: ["葬送のフリーレン"],
    russian: "Провожающая в последний путь Фрирен",
    name: "Sousou no Frieren",
    aired_on: "2023-09-29",
    kind: "tv",
    status: "released",
    episodes: 28,
    duration: 24,
    score: 9.24,
    studios: [{ name: "Madhouse" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Драма", name: "Drama", key: "drama" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
    ],
    english: ["Frieren: Beyond Journey's End"],
    local: true,
  },
  {
    id: 21,
    japanese: ["ONE PIECE"],
    russian: "Ван-Пис",
    name: "One Piece",
    aired_on: "1999-10-20",
    kind: "tv",
    status: "ongoing",
    episodes: 0,
    duration: 24,
    score: 8.72,
    studios: [{ name: "Toei Animation" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
    ],
    english: ["One Piece"],
    local: true,
  },
  {
    id: 20,
    japanese: ["ナルト"],
    russian: "Наруто",
    name: "Naruto",
    aired_on: "2002-10-03",
    kind: "tv",
    status: "released",
    episodes: 220,
    duration: 23,
    score: 8.03,
    studios: [{ name: "Studio Pierrot" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
      { russian: "Боевые искусства", name: "Martial Arts", key: "martial" },
    ],
    english: ["Naruto"],
    local: true,
  },
  {
    id: 11061,
    japanese: ["HUNTER×HUNTER（ハンター×ハンター）"],
    russian: "Охотник х Охотник (2011)",
    name: "Hunter x Hunter (2011)",
    aired_on: "2011-10-02",
    kind: "tv",
    status: "released",
    episodes: 148,
    duration: 23,
    score: 9.03,
    studios: [{ name: "Madhouse" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
    ],
    english: ["Hunter x Hunter"],
    local: true,
  },
  {
    id: 30276,
    japanese: ["ワンパンマン"],
    russian: "Ванпанчмен",
    name: "One Punch Man",
    aired_on: "2015-10-05",
    kind: "tv",
    status: "released",
    episodes: 12,
    duration: 24,
    score: 8.47,
    studios: [{ name: "Madhouse" }],
    genres: [
      { russian: "Сэйнэн", name: "Seinen", key: "seinen" },
      { russian: "Комедия", name: "Comedy", key: "comedy" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Пародия", name: "Parody", key: "parody" },
      { russian: "Супер сила", name: "Super Power", key: "superpower" },
    ],
    english: ["One-Punch Man"],
    local: true,
  },
  {
    id: 31043,
    japanese: ["僕だけがいない街"],
    russian: "Город, в котором меня нет",
    name: "Boku dake ga Inai Machi",
    aired_on: "2016-01-08",
    kind: "tv",
    status: "released",
    episodes: 12,
    duration: 23,
    score: 8.31,
    studios: [{ name: "A-1 Pictures" }],
    genres: [
      { russian: "Сэйнэн", name: "Seinen", key: "seinen" },
      { russian: "Детектив", name: "Mystery", key: "mystery" },
      {
        russian: "Сверхъестественное",
        name: "Supernatural",
        key: "supernatural",
      },
      {
        russian: "Психологическое",
        name: "Psychological",
        key: "psychological",
      },
      { russian: "Триллер", name: "Thriller", key: "thriller" },
    ],
    english: ["Erased"],
    local: true,
  },
  {
    id: 32281,
    japanese: ["君の名は。"],
    russian: "Твоё имя",
    name: "Kimi no Na wa.",
    aired_on: "2016-08-26",
    kind: "movie",
    status: "released",
    episodes: 1,
    duration: 106,
    score: 8.82,
    studios: [{ name: "CoMix Wave Films" }],
    genres: [
      { russian: "Драма", name: "Drama", key: "drama" },
      {
        russian: "Сверхъестественное",
        name: "Supernatural",
        key: "supernatural",
      },
    ],
    english: ["Your Name."],
    local: true,
  },
  {
    id: 199,
    japanese: ["千と千尋の神隠し"],
    russian: "Унесённые призраками",
    name: "Sen to Chihiro no Kamikakushi",
    aired_on: "2001-07-20",
    kind: "movie",
    status: "released",
    episodes: 1,
    duration: 124,
    score: 8.77,
    studios: [{ name: "Studio Ghibli" }],
    genres: [
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      {
        russian: "Сверхъестественное",
        name: "Supernatural",
        key: "supernatural",
      },
    ],
    english: ["Spirited Away"],
    local: true,
  },
  {
    id: 1,
    japanese: ["カウボーイビバップ"],
    russian: "Ковбой Бибоп",
    name: "Cowboy Bebop",
    aired_on: "1998-04-03",
    kind: "tv",
    status: "released",
    episodes: 26,
    duration: 24,
    score: 8.75,
    studios: [{ name: "Sunrise" }],
    genres: [
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Фантастика", name: "Sci-Fi", key: "scifi" },
      { russian: "Космос", name: "Space", key: "space" },
    ],
    english: ["Cowboy Bebop"],
    local: true,
  },
  {
    id: 49387,
    japanese: ["ヴィンランド・サガ SEASON2"],
    russian: "Сага о Винланде 2",
    name: "Vinland Saga Season 2",
    aired_on: "2023-01-10",
    kind: "tv",
    status: "released",
    episodes: 24,
    duration: 25,
    score: 8.83,
    studios: [{ name: "MAPPA" }],
    genres: [
      { russian: "Сэйнэн", name: "Seinen", key: "seinen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Драма", name: "Drama", key: "drama" },
      { russian: "Исторический", name: "Historical", key: "historical" },
    ],
    english: ["Vinland Saga Season 2"],
    local: true,
  },
  {
    id: 37779,
    japanese: ["約束のネバーランド"],
    russian: "Обещанный Неверленд",
    name: "Yakusoku no Neverland",
    aired_on: "2019-01-11",
    kind: "tv",
    status: "released",
    episodes: 12,
    duration: 22,
    score: 8.46,
    studios: [{ name: "CloverWorks" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Детектив", name: "Mystery", key: "mystery" },
      { russian: "Фэнтези", name: "Fantasy", key: "fantasy" },
      { russian: "Фантастика", name: "Sci-Fi", key: "scifi" },
      {
        russian: "Психологическое",
        name: "Psychological",
        key: "psychological",
      },
      { russian: "Триллер", name: "Thriller", key: "thriller" },
    ],
    english: ["The Promised Neverland"],
    local: true,
  },
  {
    id: 37520,
    japanese: ["どろろ"],
    russian: "Дороро",
    name: "Dororo",
    aired_on: "2019-01-07",
    kind: "tv",
    status: "released",
    episodes: 24,
    duration: 24,
    score: 8.26,
    studios: [{ name: "Tezuka Productions" }, { name: "MAPPA" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Приключения", name: "Adventure", key: "adventure" },
      { russian: "Исторический", name: "Historical", key: "historical" },
      { russian: "Самураи", name: "Samurai", key: "samurai" },
      {
        russian: "Сверхъестественное",
        name: "Supernatural",
        key: "supernatural",
      },
    ],
    english: ["Dororo"],
    local: true,
  },
  {
    id: 40028,
    japanese: ["進撃の巨人 The Final Season"],
    russian: "Атака титанов: Финал",
    name: "Shingeki no Kyojin: The Final Season",
    aired_on: "2020-12-07",
    kind: "tv",
    status: "released",
    episodes: 16,
    duration: 23,
    score: 8.79,
    studios: [{ name: "MAPPA" }],
    genres: [
      { russian: "Сёнен", name: "Shounen", key: "shounen" },
      { russian: "Экшен", name: "Action", key: "action" },
      { russian: "Драма", name: "Drama", key: "drama" },
      { russian: "Военное", name: "Military", key: "military" },
      { russian: "Триллер", name: "Thriller", key: "thriller" },
    ],
    english: ["Attack on Titan: Final Season"],
    local: true,
  },
];
export function filterOffline(
  list,
  {
    query = "",
    kind = "",
    status = "",
    year = "",
    include = [],
    exclude = [],
    order = "popularity",
  } = {},
) {
  const rows = list.filter((a) => {
    const keys = new Set(a.genres.map((g) => g.key));
    return (
      titleMatches(a, query) &&
      (!kind || a.kind === kind) &&
      (!status || a.status === status) &&
      (!year || a.aired_on.slice(0, 4) === String(year)) &&
      include.every((k) => keys.has(k)) &&
      !exclude.some((k) => keys.has(k))
    );
  });
  if (order === "ranked") rows.sort((a, b) => b.score - a.score);
  if (order === "aired_on")
    rows.sort((a, b) => b.aired_on.localeCompare(a.aired_on));
  if (order === "name")
    rows.sort((a, b) => a.russian.localeCompare(b.russian, "ru"));
  return rows;
}
