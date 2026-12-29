import { voiceStudio, withoutVoiceStudio } from "./voices.mjs";

const qualityNumber = new Set([
  240, 360, 480, 576, 720, 1080, 1440, 2160, 4320,
]);
const seasonPattern =
  /(?:^|[^a-zа-яё0-9])(?:season|сезон|s)[\s._-]*(?:№|no\.?)?[\s._-]*(\d{1,2})(?=$|[^0-9a-zа-яё]|e\d)|(?:^|\D)(\d{1,2})(?:-?й|-?я|-?е)?[\s._-]*(?:№|no\.?)?[\s._-]*сезон(?![а-яё])|(?:^|[\s._\[(])(\d{1,2})x\d{1,4}(?!\d)/gi;
const episodePattern =
  /(?:^|[^a-zа-яё0-9])(?:s\d{1,2}[\s._-]*e|(?:ep(?:isode)?|e|серия)[\s._#-]*|\d{1,2}x)(\d{1,4})(?!\d)|(?:^|[\s._\[(])(\d{1,4})[\s._-]*серия(?![а-яё])/gi;
// In E03.1080p the dot separates tags. In E03.5 it is a decimal point.
const videoTag =
  /\.(?:\d{3,4}[pi]|\d{3,4}x\d{3,4}|(?:8|10|12)bit)(?=$|[\s._()[\]-])/g;
const normalize = (s) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase();
const fresh = (pattern) => new RegExp(pattern.source, pattern.flags);

function inferNumber(name) {
  // A range, special or extra must never be treated as a single regular episode.
  const noSeason = name.replace(
    /(?:^|[^a-zа-яё0-9])(?:season|сезон|s)[\s._-]*(?:№|no\.?)?[\s._-]*\d{1,2}(?=$|[^0-9a-zа-яё]|e\d)/gi,
    " ",
  );
  if (
    /(?:^|[^a-zа-яё])(?:op|ed|ova|oad|pv|ncop|nced|trailer|preview|special|спецвыпуск|трейлер|опенинг|эндинг)(?![a-zа-яё])/.test(
      name,
    ) ||
    /\d\s*[-–—+&]\s*(?:ep?)?\d+(?=$|[\s._()[\]-])/.test(noSeason) ||
    /(?:e(?:p(?:isode)?)?|серия|\d{1,2}x)[\s._#-]*\d+(?:[.,]|ep?)\d+/.test(
      noSeason.replace(videoTag, " "),
    )
  )
    return -1;
  const marked = [...name.matchAll(fresh(episodePattern))].map((m) =>
    Number(m[1] || m[2]),
  );
  if (marked.length)
    return marked[0] > 0 && new Set(marked).size === 1 ? marked[0] : -1;
  const base = withoutVoiceStudio(name)
    .replace(fresh(seasonPattern), " ")
    .replace(
      /[\[(][^\])]*(?:\d{3,4}[pi]|[hx][ .]?26[45]|hevc|av1|aac|web[- ]?dl|blu[- ]?ray)[^\])]*[\])]/gi,
      " ",
    )
    .replace(
      /(?:^|[\s._-])(?:\d{3,4}[pi]|[hx][ .]?26[45]|hevc|av1|aac|web[- ]?dl|blu[- ]?ray)(?=$|[\s._-])/gi,
      " ",
    )
    .replace(/[\[(][\s._-]*[\])]/g, " ")
    .replace(/^[\s._-]+|[\s._-]+$/g, "");
  const nums = [
    ...base.matchAll(/(?:^|[\s._\[(\-])(\d{1,4})(?=$|[\s._\])\-])/g),
  ];
  if (!nums.length) return 0;
  if (nums.length > 1 || /(?:^|\D)\d+\.\d+(?:$|\D)/.test(base)) return -1;
  const n = Number(nums[0][1]);
  if (!n || qualityNumber.has(n) || (n >= 1900 && n <= 2099)) return -1;
  if (
    /^(?:\d{1,4})(?:$|[. _-])|(?:^|[\s._-])\d{1,4}$|[\[(]\d{1,4}[\])]/.test(
      base,
    )
  )
    return n;
  return -1;
}

// A folder import only uses explicit episodes (except single films). For an
// individual file selection a unique unnumbered dub can target the current episode.
export function matchVoiceFiles(
  files,
  { folder = false, episode = 1, total = 0, movie = false } = {},
) {
  const seasons = new Set(),
    counts = new Map(),
    rows = [];
  const skipped = { unknown: 0, number: 0, range: 0 };
  const max = Number.isSafeInteger(total) && total > 0 ? total : 9999;
  for (const [index, file] of files.entries()) {
    const name = normalize(file.name).replace(/\.[^.]+$/, "");
    const context = (folder ? normalize(file.group) + " " : "") + name;
    // season context is parsed from the folder label before any episode fallback.
    const studio = voiceStudio(context);
    if (!studio) {
      skipped.unknown++;
      continue;
    }
    for (const m of context.matchAll(fresh(seasonPattern)))
      seasons.add(Number(m[1] || m[2] || m[3]));
    counts.set(studio, (counts.get(studio) || 0) + 1);
    rows.push({ index, studio, number: inferNumber(name) });
  }
  if (seasons.size > 1)
    throw Error(
      "Найдены разные сезоны (" +
        [...seasons].sort((a, b) => a - b).join(", ") +
        "). Выберите файлы только одного сезона.",
    );
  const matched = [];
  for (const row of rows) {
    if (row.number === 0 && counts.get(row.studio) === 1) {
      if (movie) row.number = 1;
      else if (!folder) row.number = episode;
    }
    if (!Number.isSafeInteger(row.number) || row.number < 1) skipped.number++;
    else if (row.number > max) skipped.range++;
    else matched.push(row);
  }
  return { matched, skipped };
}
