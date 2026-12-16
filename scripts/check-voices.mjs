// Read-only release check. With no arguments this runs offline. It never
// executes external scripts, follows page redirects or retrieves video segments.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createLibria } from "../electron/libria.cjs";
import { voiceURL } from "../electron/voice-pages.cjs";
import { voicePages, knownVoicePages } from "../src/voices.mjs";

const names = {
  20: "Наруто, сезон 1",
  5114: "Стальной алхимик. Братство",
  11061: "Охотник х Охотник",
  30276: "Ванпанчмен, сезон 1",
  31043: "Город, в котором меня нет",
  32281: "Твоё имя",
  34134: "Ванпанчмен, сезон 2",
  37520: "Дороро",
  37521: "Сага о Винланде, сезон 1",
  37779: "Обещанный Неверленд, сезон 1",
  38000: "Клинок, рассекающий демонов, сезон 1",
  38668: "Обещанный Неверленд, сезон 2",
  40748: "Магическая битва, сезон 1",
  47778: "Клинок, рассекающий демонов. Квартал красных фонарей",
  48561: "Магическая битва 0",
  48583: "Атака титанов. Финал, часть 2",
  49387: "Сага о Винланде, сезон 2",
  51009: "Магическая битва, сезон 2",
  51019: "Клинок, рассекающий демонов. Деревня кузнецов",
  52991: "Провожающая в последний путь Фрирен, сезон 1",
  55701: "Клинок, рассекающий демонов. Тренировка столпов",
};
const catalogFile = new URL("../docs/voice-catalog.md", import.meta.url);
const items = Object.keys(voicePages).map(Number);
function entries(id) {
  const { year, count } = voicePages[id];
  const pages = knownVoicePages(id, year, count);
  if (
    !names[id] ||
    !pages.length ||
    knownVoicePages(id, year, count + 1).length
  )
    throw Error("Проверьте название и границы сезона " + id);
  return pages.map(({ site, path }) => ({
    id,
    site,
    year,
    url: voiceURL(site, path),
  }));
}
export function catalog() {
  const sorted = [...items].sort((a, b) =>
    names[a].localeCompare(names[b], "ru"),
  );
  const lines = sorted.map((id) => {
    const { year, count } = voicePages[id];
    const pages = entries(id).map(
      ({ site, url }) => "[" + site + "](" + url + ")",
    );
    return (
      "| " +
      [names[id], year, count === 1 ? "Фильм" : count, pages.join(" · ")].join(
        " | ",
      ) +
      " |"
    );
  });
  return [
    "# Где найти другие озвучки в ANIKAI",
    "",
    "Откройте карточку, выберите серию и посмотрите раздел «Ещё озвучки на сайтах студий». Ссылки для подходящего сезона появляются автоматически. На сайте выберите нужную серию. Условия просмотра и наличие звука зависят от сайта.",
    "",
    "Для совместного просмотра используйте источник в плеере ANIKAI. В нём доступны релизы AniLiberty и звуковые дорожки самого видео. На телефоне при нескольких дорожках появится кнопка «Озвучка». Отдельного бесплатного каталога StudioBand в этой сборке нет.",
    "",
    "| Фильм или сезон | Год | Серий | Страницы в браузере |",
    "|---|---:|---:|---|",
    ...lines,
    "",
    "Число серий относится к сезону. Если в вашем регионе видео недоступно, ссылка на страницу может по-прежнему открываться.",
    "",
    "[Как переключить звук и добавить свои файлы](guide.md#как-выбрать-озвучку) · [Установка на телефон](../android/README.md)",
    "",
  ].join("\n");
}
export function matchesCatalog(markdown) {
  // Git can check out generated Markdown as CRLF on Windows.
  return markdown.replaceAll("\r\n", "\n") === catalog();
}
export function validPage({ site, year }, html) {
  const foundYear = html.match(/\/year\/(\d{4})\//)?.[1];
  if (foundYear !== String(year)) return false;
  return site === "AniDub"
    ? html.includes('id="playeriframe"') && /<h2>[^<]+<\/h2>/i.test(html)
    : site === "AniStar" &&
        html.includes('class="video_as"') &&
        /<h1[^>]*>[^<]+<\/h1>/i.test(html);
}

async function bounded(url, charset) {
  const response = await fetch(url, {
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !response.body) throw Error("HTTP " + response.status);
  const chunks = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > 768 * 1024) throw Error("Слишком большой ответ");
    chunks.push(part);
  }
  return new TextDecoder(charset).decode(Buffer.concat(chunks));
}
export function validPlaylist(url) {
  const u = new URL(url);
  return (
    u.protocol === "https:" &&
    !u.port &&
    !u.username &&
    !u.password &&
    /(^|\.)(libria\.fun|aniliberty\.top|anilibria\.tv)$/.test(u.hostname) &&
    u.pathname.endsWith(".m3u8")
  );
}
async function checkSeason(api, release, id) {
  const { anime, episodes } = await api.details(release);
  const row = voicePages[id];
  if (
    anime.providerId !== release ||
    anime.shikimoriId !== id ||
    anime.playbackRestricted ||
    Number(anime.aired_on) !== row.year
  )
    throw Error("Идентификатор, год или ограничения поставщика");
  const samples = new Set([1, row.count]);
  for (const ep of samples) {
    const src = episodes.find((x) => x.ordinal === ep)?.sources[0];
    const url = src?.variants?.find((v) => v.height === 720)?.url;
    if (!url || !validPlaylist(url)) throw Error("Недоступен плейлист 720p");
    const text = await bounded(url, "utf-8");
    if (!text.startsWith("#EXTM3U") || !text.includes("#EXTINF:"))
      throw Error("Неверный плейлист");
    console.log("HLS", id, ep, "OK");
  }
  return samples.size;
}
async function live() {
  const pages = items.flatMap(entries);
  const failures = [];
  let checked = 0;
  await Promise.all(
    ["AniDub", "AniStar"].map(async (site) => {
      for (const entry of pages.filter((p) => p.site === site)) {
        try {
          const html = await bounded(
            entry.url,
            site === "AniStar" ? "windows-1251" : "utf-8",
          );
          if (!validPage(entry, html)) throw Error();
          checked++;
        } catch {
          failures.push(site + " " + entry.id);
        }
      }
    }),
  );
  console.log("Проверено страниц", checked, "из", pages.length);
  const api = createLibria();
  for (const [release, id] of [
    [8789, 40748],
    [6826, 32281],
    [9542, 52991],
  ]) {
    try {
      await checkSeason(api, release, id);
    } catch {
      failures.push("AniLiberty " + id);
    }
  }
  if (failures.length)
    throw Error("Не удалось подтвердить доступность — " + failures.join(", "));
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const text = catalog();
  if (process.argv.includes("--write")) await writeFile(catalogFile, text);
  if (!matchesCatalog(await readFile(catalogFile, "utf8")))
    throw Error(
      "Обновите список командой node scripts/check-voices.mjs --write",
    );
  console.log(
    "Фильмы и сезоны —",
    items.length,
    "· страницы —",
    items.flatMap(entries).length,
  );
  if (process.argv.includes("--live")) await live();
}
