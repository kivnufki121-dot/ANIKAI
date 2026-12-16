import { renderVoicePages } from "./voices.mjs";
const $ = (id) => document.getElementById(id);
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg",
    s = document.createElementNS(ns, "svg"),
    u = document.createElementNS(ns, "use");
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", "#" + name);
  s.append(u);
  return s;
}
function button(text, fn, cls) {
  const b = el("button", text, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function native(action, args = {}) {
  location.href =
    "anikai://" +
    action +
    "?" +
    new URLSearchParams(args).toString().replace(/\+/g, "%20");
}
let tip;
function say(text) {
  clearTimeout(tip);
  $("toast").textContent = text;
  $("toast").hidden = false;
  tip = setTimeout(() => ($("toast").hidden = true), 3500);
}
function stored(k) {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
let favorites = stored("favorites"),
  log = stored("log"),
  imports = stored("imports"),
  tab = "main",
  from = "main",
  scroll = 0,
  mode = "history",
  sequence = 0,
  online = true,
  query = "",
  page = 1,
  selected;
function persist() {
  try {
    localStorage.setItem("favorites", JSON.stringify(favorites));
    localStorage.setItem("log", JSON.stringify(log));
    localStorage.setItem("imports", JSON.stringify(imports));
  } catch {
    say("Свободного места на устройстве недостаточно.");
  }
}
const seed = offlineTitles.map((a) => ({
  id: "sh-" + a.id,
  title: a.russian || a.name,
  other: [a.name, ...(a.english || [])].join(" "),
  year: a.aired_on.slice(0, 4),
  kind: a.kind === "movie" ? "Фильм" : "Сериал",
  score: a.score,
  poster: "/art/" + a.id + ".jpg",
  episodes: a.episodes,
  genres: a.genres.map((g) => g.name).join(" · "),
}));
function normalize(r) {
  if (!Number.isSafeInteger(r?.id) || typeof r.name?.main !== "string")
    return null;
  const src = r.poster?.optimized?.src || r.poster?.src || "";
  return {
    id: "al-" + r.id,
    title: r.name.main,
    year: r.year || "",
    kind: r.type?.description || "Аниме",
    genres: (r.genres || []).map((g) => g.name).join(" · "),
    episodes: r.episodes_total || "",
    poster: /^\/storage\/[\w./-]+\.(jpg|jpeg|png|webp|avif)$/.test(src)
      ? "https://aniliberty.top" + src
      : "",
  };
}
function poster(a) {
  const box = el("span", null, "poster");
  const img = el("img");
  img.alt = "";
  img.loading = "lazy";
  img.onerror = () => {
    img.onerror = null;
    img.src = "/icon.svg";
  };
  img.src = a.poster || "/icon.svg";
  box.append(img);
  if (a.score)
    box.append(el("span", "★ " + Number(a.score).toFixed(1), "score"));
  return box;
}
function tile(a) {
  const b = button(null, () => details(a), "tile");
  b.append(
    poster(a),
    el("b", a.title),
    el("small", [a.year, a.kind].filter(Boolean).join(" · ")),
  );
  return b;
}
const fav = (a) => favorites.some((m) => m.id === a.id);
function saveButton(a, b) {
  b.setAttribute("aria-pressed", String(fav(a)));
  b.setAttribute("aria-label", fav(a) ? "Убрать из избранного" : "В избранное");
  b.onclick = () => {
    const was = fav(a);
    favorites = was
      ? favorites.filter((m) => m.id !== a.id)
      : [a, ...favorites];
    persist();
    saveButton(a, b);
    say(was ? "Убрано из избранного" : "Добавлено в избранное");
    if (a.id === pick.id && b !== $("featureSave"))
      saveButton(pick, $("featureSave"));
  };
}
function show(next) {
  tab = next;
  for (const n of document.querySelectorAll("main>section"))
    n.hidden = n.id !== tab;
  for (const b of document.querySelectorAll("[data-tab]")) {
    b.classList.toggle(
      "active",
      b.dataset.tab === (tab === "detail" ? from : tab),
    );
  }
  if (
    tab === "catalog" &&
    !$("matches").childElementCount &&
    !$("status").textContent
  )
    search("", true);
  if (tab === "mine") library();
  window.scrollTo(0, 0);
}
function back() {
  if (tab === "detail") {
    show(from);
    window.scrollTo(0, scroll);
  } else if (tab !== "main") show("main");
  else native("exit");
}
window.backPressed = back;
for (const b of document.querySelectorAll("[data-tab]"))
  b.onclick = () => show(b.dataset.tab);
$("openFile").onclick = () => native("video");
$("party").onclick = () => show("rooms");
$("explore").onclick = () => show("catalog");
const pick = seed.find((x) => x.id === "sh-32281");
$("feature").onclick = () => details(pick);
saveButton(pick, $("featureSave"));
$("picks").append(...seed.filter((a) => a.kind !== "Фильм").map(tile));
$("films").append(...seed.filter((a) => a.kind === "Фильм").map(tile));
window.invitation = (link) => {
  show("rooms");
  $("link").value = link;
  $("roomError").textContent = "";
};
$("pairJoin").onclick = () => native("direct");
$("invite").onsubmit = (e) => {
  e.preventDefault();
  const link = $("link").value.trim();
  if (
    !/^https:\/\/[a-z0-9][a-z0-9-]{2,62}\.trycloudflare\.com\/#[A-Za-z0-9_-]{32}$/.test(
      link,
    )
  ) {
    $("roomError").textContent =
      "Вставьте полную ссылку из раздела «Через интернет», включая часть после #.";
    return;
  }
  $("roomError").textContent = "";
  $("link").value = "";
  native("join", { link });
};
async function get(path) {
  const r = await fetch("/api/" + path, { cache: "no-store" });
  if (!r.ok) throw Error();
  return r.json();
}
async function search(term, network, more = false) {
  const id = ++sequence,
    box = $("matches");
  online = network;
  query = term.trim();
  $("query").value = term;
  if (!more) {
    page = 1;
    box.replaceChildren();
  }
  $("online").classList.toggle("active", online);
  $("offline").classList.toggle("active", !online);
  $("more").hidden = true;
  if (!online) {
    const list = seed.filter((a) =>
      (a.title + " " + a.other).toLowerCase().includes(query.toLowerCase()),
    );
    box.replaceChildren(...list.map(tile));
    $("status").textContent = list.length
      ? "Встроенная подборка. Для просмотра выберите свой файл или найдите озвучку онлайн."
      : "В подборке совпадений нет.";
    return;
  }
  $("status").textContent = "Ищем в AniLiberty…";
  try {
    const next = more ? page + 1 : 1;
    const r = await get(
      "catalog?page=" + next + "&q=" + encodeURIComponent(query),
    );
    if (id !== sequence) return;
    const list = r.data.map(normalize).filter(Boolean);
    for (const a of list) box.append(tile(a));
    page = next;
    $("status").textContent = box.childElementCount
      ? ""
      : "Ничего не найдено. Попробуйте другое название.";
    $("more").hidden = !(
      page < Number(r.meta?.pagination?.total_pages) ||
      (!r.meta && list.length === 18)
    );
  } catch {
    if (id !== sequence) return;
    $("status").textContent =
      "Каталог недоступен. Проверьте сеть или откройте подборку «На устройстве».";
    $("more").hidden = !more;
  }
}
$("lookup").onsubmit = (e) => {
  e.preventDefault();
  $("query").blur();
  search($("query").value, online);
};
$("online").onclick = () => search($("query").value, true);
$("offline").onclick = () => search($("query").value, false);
$("more").onclick = () => search(query, online, true);
function streaming(a) {
  return /^al-\d+$/.test(a.id);
}
function selectChoice(box, id, text, options, onChange) {
  const label = el("label", text);
  label.htmlFor = id;
  const select = el("select");
  select.id = id;
  for (const [key, value] of options) select.append(new Option(value, key));
  select.onchange = onChange;
  box.append(label, select);
  return select;
}
const previous = (id) => log.find((a) => a.id === id);
let episodeProgress = stored("episodeProgress")
  .filter(
    (x) =>
      x &&
      /^al-\d+$/.test(x.id) &&
      /^\d+(?:\.\d+)?$/.test(String(x.ep)) &&
      Number.isFinite(x.ms) &&
      x.ms >= 0,
  )
  .slice(0, 500);
function episodePosition(id, ep) {
  const match = episodeProgress.find(
    (x) => x.id === id && String(x.ep) === String(ep),
  );
  if (match) return match;
  const legacy = previous(id);
  return legacy && String(legacy.ep) === String(ep) ? legacy : null;
}
const time = (ms) =>
  Math.floor(ms / 60000) +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");
async function details(a, verifiedRelease = null) {
  if (tab !== "detail") {
    from = tab;
    scroll = window.scrollY;
  }
  selected = a;
  show("detail");
  const seq = ++sequence;
  const box = $("detail"),
    head = el("div", null, "row"),
    heart = button(null, null, "heart square");
  const close = button("Назад", back, "plain");
  close.prepend(icon("back"));
  heart.append(icon("heart"));
  saveButton(a, heart);
  head.append(close, heart);
  const summary = el("div", null, "summary"),
    body = el("div");
  const info = [a.year, a.kind, a.episodes > 1 ? a.episodes + " сер." : ""]
    .filter(Boolean)
    .join(" · ");
  body.append(
    el("div", streaming(a) ? "ANILIBERTY" : "ПОДБОРКА", "tag"),
    el("h1", a.title),
    el("div", info, "meta"),
    el("p", a.genres),
  );
  summary.append(poster(a), body);
  box.replaceChildren(head, summary);
  const pages = el("div", null, "voice-panel");
  pages.id = "voicePanel";
  let seasonId = /^sh-[1-9]\d*$/.test(a.id) ? Number(a.id.slice(3)) : null;
  function showPages(episode) {
    renderVoicePages(pages, seasonId, a.year, episode, (site, path) =>
      native("voice", { site, path }),
    );
  }
  showPages(a.ep || 1);
  const local = button(
    "Открыть файл серии",
    () =>
      native("video", {
        title: a.title,
        ep: $("episode")?.value || a.ep || 1,
        ms: a.ms || 0,
      }),
    "wide",
  );
  local.prepend(icon("folder"));
  if (!streaming(a)) {
    const find = button(
      "Найти озвучку",
      () => {
        search(a.title, true);
        show("catalog");
      },
      "primary wide",
    );
    find.prepend(icon("search"));
    box.append(find, pages, local);
    if (a.ep)
      box.append(
        el("p", "Сохранено на ПК · Серия " + a.ep + " · " + time(a.ms || 0)),
      );
    if (!seasonId || !seed.some((entry) => entry.id === a.id)) return;
    // Search only public catalogue records from the built-in selection.
    // Never use a user's filenames, imported library or history as search text.
    const tip = el("p", "Ищем озвучку этого сезона в AniLiberty…");
    box.append(tip);
    const preset = seed.find((entry) => entry.id === a.id);
    try {
      const result = await get(
        "catalog?page=1&q=" + encodeURIComponent(preset.title),
      );
      if (seq !== sequence || selected !== a || tab !== "detail") return;
      const match = result.data?.find(
        (x) =>
          x?.shikimori?.id === seasonId &&
          Number.isSafeInteger(x.id) &&
          x.id > 0 &&
          !x.is_blocked_by_geo &&
          !x.is_blocked_by_copyrights,
      );
      if (!match) {
        tip.textContent =
          "Автоматически найти релиз не удалось. Доступен поиск по названию.";
        return;
      }
      const resolved = normalize(match);
      if (!resolved) throw Error();
      const verified = await get("releases/" + match.id);
      if (seq !== sequence || selected !== a || tab !== "detail") return;
      if (
        verified.id !== match.id ||
        verified.shikimori?.id !== seasonId ||
        verified.is_blocked_by_geo ||
        verified.is_blocked_by_copyrights
      )
        throw Error();
      await details(resolved, verified);
    } catch {
      tip.textContent = "Поиск временно недоступен. Можно открыть свой файл.";
    }
    return;
  }
  const pane = el("div", null, "panel pad");
  pane.append(el("p", "Загружаем серии…"));
  box.append(pane, pages, local);
  try {
    const r = verifiedRelease || (await get("releases/" + a.id.slice(3)));
    if (seq !== sequence || selected !== a || tab !== "detail") return;
    if ("al-" + r.id !== a.id) throw Error();
    seasonId = r.shikimori?.id;
    showPages(a.ep || 1);
    pane.replaceChildren();
    if (r.is_blocked_by_geo || r.is_blocked_by_copyrights) {
      pane.append(el("p", "Поставщик ограничил просмотр этого релиза."));
      return;
    }
    const releases = [r];
    const heights = [720, 1080, 480];
    const usable = (x) =>
      Array.isArray(x?.episodes)
        ? x.episodes.filter(
            (e) =>
              Number.isFinite(e?.ordinal) &&
              e.ordinal > 0 &&
              heights.some((h) => validStream(e["hls_" + h])),
          )
        : [];
    function validStream(value) {
      if (typeof value !== "string" || value.length > 4096) return false;
      try {
        const u = new URL(value);
        return (
          u.protocol === "https:" &&
          !u.username &&
          !u.password &&
          !u.port &&
          /(^|\.)(libria\.fun|aniliberty\.top|anilibria\.tv)$/.test(
            u.hostname,
          ) &&
          u.pathname.endsWith(".m3u8") &&
          !value.includes("\\")
        );
      } catch {
        return false;
      }
    }
    const label = (x) =>
      "AniLiberty · " + (x.name?.main || a.title) + " (#" + x.id + ")";
    const old = previous(a.id);
    let preferred = String(r.id);
    try {
      preferred = localStorage.getItem("dub-edition:" + a.id) || preferred;
    } catch {}
    const ep = selectChoice(pane, "episode", "Серия", [], refresh);
    const dub = selectChoice(
      pane,
      "dubEdition",
      "Озвучка / версия релиза",
      [],
      () => {
        preferred = dub.value;
        try {
          localStorage.setItem("dub-edition:" + a.id, preferred);
        } catch {}
        refreshQuality();
      },
    );
    let preferredHeight = "";
    try {
      preferredHeight = localStorage.getItem("video-height") || "";
    } catch {}
    const quality = selectChoice(pane, "quality", "Качество", [], () => {
      preferredHeight = quality.value;
      try {
        localStorage.setItem("video-height", preferredHeight);
      } catch {}
    });
    const status = el("p", "Ищем доступные версии…");
    status.setAttribute("role", "status");
    function chosen() {
      return releases.find((x) => String(x.id) === dub.value);
    }
    function item() {
      return usable(chosen()).find((e) => String(e.ordinal) === ep.value);
    }
    function offset() {
      const latest = episodePosition("al-" + dub.value, ep.value);
      return latest && !latest.finished ? latest.ms || 0 : 0;
    }
    const play = button(
      "Смотреть",
      () => {
        const x = chosen(),
          e = item(),
          url = e?.["hls_" + quality.value];
        if (!x || !validStream(url)) return;
        native("watch", {
          id: "al-" + x.id,
          title: x.name?.main || a.title,
          url,
          ep: ep.value,
          ms: offset(),
        });
      },
      "wide primary",
    );
    function refreshQuality() {
      const e = item();
      quality.replaceChildren(
        ...heights
          .filter((h) => validStream(e?.["hls_" + h]))
          .map((h) => new Option(h + "p", h)),
      );
      if ([...quality.options].some((o) => o.value === preferredHeight))
        quality.value = preferredHeight;
      quality.disabled = !quality.options.length;
      play.disabled = quality.disabled;
      play.textContent = offset()
        ? "Продолжить с " + time(offset())
        : "Смотреть";
      play.prepend(icon("play"));
    }
    function refresh() {
      showPages(ep.value || 1);
      const options = releases.filter((x) =>
        usable(x).some((e) => String(e.ordinal) === ep.value),
      );
      dub.replaceChildren(
        ...options.map((x) => new Option(label(x), String(x.id))),
      );
      if (options.some((x) => String(x.id) === preferred))
        dub.value = preferred;
      dub.disabled = options.length < 2;
      refreshQuality();
    }
    function updateEpisodes(wanted) {
      const ordinals = [
        ...new Set(releases.flatMap((x) => usable(x).map((e) => e.ordinal))),
      ].sort((a, b) => a - b);
      ep.replaceChildren(
        ...ordinals.map((n) => new Option(String(n), String(n))),
      );
      if (ordinals.some((n) => String(n) === String(wanted)))
        ep.value = String(wanted);
      ep.disabled = !ordinals.length;
      refresh();
    }
    pane.append(play, status);
    updateEpisodes(old?.ep);
    const key = r.shikimori?.id;
    if (Number.isSafeInteger(key) && key > 0) {
      const find = button(
        "Повторить поиск озвучек",
        async () => {
          find.disabled = true;
          status.textContent = "Проверяем совпадения…";
          try {
            const candidates = new Set();
            let partial = false,
              successful = false;
            const queries = [
              ...new Set(
                [a.title, r.name?.english].filter(
                  (x) => typeof x === "string" && x.trim(),
                ),
              ),
            ].slice(0, 2);
            for (const q of queries) {
              for (let page = 1; page <= 2; page++) {
                try {
                  const result = await get(
                    "catalog?page=" +
                      page +
                      "&q=" +
                      encodeURIComponent(q.slice(0, 140)),
                  );
                  if (seq !== sequence || selected !== a || tab !== "detail")
                    return;
                  if (!Array.isArray(result.data)) throw Error("catalog");
                  successful = true;
                  for (const x of result.data)
                    if (
                      x?.shikimori?.id === key &&
                      Number.isSafeInteger(x.id) &&
                      x.id > 0 &&
                      x.id !== r.id &&
                      !x.is_blocked_by_geo &&
                      !x.is_blocked_by_copyrights
                    )
                      candidates.add(x.id);
                  if (!(Number(result.meta?.pagination?.total_pages) > page))
                    break;
                  if (page === 2) partial = true;
                } catch {
                  partial = true;
                  break;
                }
              }
            }
            if (!successful) throw Error("catalog");
            const ids = [...candidates].slice(0, 3);
            partial ||= candidates.size > ids.length;
            const results = await Promise.allSettled(
              ids.map((id) => get("releases/" + id)),
            );
            if (seq !== sequence || selected !== a || tab !== "detail") return;
            const verified = results.flatMap((result, i) => {
              const x = result.value;
              return result.status === "fulfilled" &&
                x?.id === ids[i] &&
                x.shikimori?.id === key &&
                !x.is_blocked_by_geo &&
                !x.is_blocked_by_copyrights &&
                usable(x).length &&
                typeof x.name?.main === "string"
                ? [x]
                : [];
            });
            partial ||= results.some((x) => x.status === "rejected");
            releases.splice(1, releases.length - 1, ...verified);
            updateEpisodes(ep.value || old?.ep);
            status.textContent = verified.length
              ? "Найдено версий — " +
                releases.length +
                ". Для каждой серии показаны доступные варианты. У них может быть одна и та же студия."
              : "В проверенной части каталога других доступных версий не найдено.";
            if (partial) status.textContent += " Поиск неполный.";
          } catch {
            status.textContent =
              "Поиск других версий недоступен. Текущая версия сохранена.";
          } finally {
            find.disabled = false;
          }
        },
        "wide",
      );
      pane.append(find);
      void find.onclick();
    } else
      status.textContent =
        "Нет подтверждённого ID сезона для поиска других версий.";
    if (r.description) {
      const desc = el("details");
      desc.append(
        el("summary", "Описание"),
        el("p", String(r.description).slice(0, 3000)),
      );
      box.append(desc);
    }
  } catch {
    if (seq === sequence)
      pane.replaceChildren(
        el("p", "Не удалось загрузить список серий."),
        button("Повторить", () => details(a)),
      );
  }
}
function entry(a, remove) {
  const row = el("div", null, "entry"),
    info = el("span"),
    local = a.id.startsWith("file-");
  const go = button(null, () =>
    local
      ? native("video", {
          id: a.id,
          title: a.title,
          ep: a.ep || 1,
          ms: a.ms || 0,
        })
      : details(a),
  );
  info.append(
    el("b", a.title),
    el(
      "small",
      a.ep
        ? a.finished
          ? "Просмотрено"
          : "Серия " + a.ep + " · " + time(a.ms || 0)
        : [a.year, a.kind].filter(Boolean).join(" · "),
    ),
  );
  const img = local ? el("span", null, "orb") : poster(a);
  if (local) img.append(icon("play"));
  go.append(img, info);
  row.append(go);
  if (remove) {
    const del = button(null, remove, "square");
    del.append(icon("close"));
    del.setAttribute("aria-label", "Убрать из списка");
    row.append(del);
  }
  return row;
}
function recent() {
  $("recent").hidden = !log.some((a) => !a.finished);
  $("last").replaceChildren(
    ...log
      .filter((a) => !a.finished)
      .slice(0, 2)
      .map((a) => entry(a)),
  );
}
window.progress = (v) => {
  const known = (selected?.id === v.id ? selected : previous(v.id)) || {};
  log = [{ ...known, ...v }, ...log.filter((a) => a.id !== v.id)].slice(0, 150);
  if (
    /^al-\d+$/.test(v.id) &&
    /^\d+(?:\.\d+)?$/.test(String(v.ep)) &&
    Number.isFinite(v.ms) &&
    v.ms >= 0
  ) {
    episodeProgress = [
      { id: v.id, ep: String(v.ep), ms: v.ms, finished: !!v.finished },
      ...episodeProgress.filter(
        (x) => x.id !== v.id || String(x.ep) !== String(v.ep),
      ),
    ].slice(0, 500);
    try {
      localStorage.setItem("episodeProgress", JSON.stringify(episodeProgress));
    } catch {}
  }
  persist();
  recent();
  if (tab === "mine") library();
  if (
    tab === "detail" &&
    "al-" + $("dubEdition")?.value === v.id &&
    $("episode")?.value === v.ep
  ) {
    const play = $("detail").querySelector(".panel button.primary");
    if (play) {
      play.textContent =
        v.finished || !v.ms ? "Смотреть" : "Продолжить с " + time(v.ms);
      play.prepend(icon("play"));
    }
  }
};
function library(next = mode) {
  mode = next;
  for (const key of ["history", "favorites", "import"])
    $(key + "Tab").classList.toggle("active", mode === key);
  $("transfer").hidden = mode !== "import";
  const list =
    mode === "favorites" ? favorites : mode === "history" ? log : imports;
  const box = $("library");
  box.replaceChildren();
  if (!list.length && mode !== "import")
    box.append(
      el(
        "p",
        mode === "history"
          ? "Здесь появятся просмотренные серии и видео с телефона."
          : "Нажмите на сердечко в карточке, чтобы сохранить аниме.",
      ),
    );
  for (const a of list)
    box.append(
      entry(a, () => {
        if (mode === "history" && a.id.startsWith("file-"))
          native("forget", { id: a.id });
        if (mode === "history") {
          episodeProgress = episodeProgress.filter((x) => x.id !== a.id);
          try {
            localStorage.setItem(
              "episodeProgress",
              JSON.stringify(episodeProgress),
            );
          } catch {}
        }
        list.splice(list.indexOf(a), 1);
        persist();
        library();
        recent();
        saveButton(pick, $("featureSave"));
      }),
    );
}
for (const key of ["history", "favorites", "import"])
  $(key + "Tab").onclick = () => library(key);
recent();
let backup;
function transfer(data) {
  if (
    data?.version !== 1 ||
    (!data.library && !data.history && !data.favorites)
  )
    throw Error();
  const map = new Map();
  for (const kind of ["library", "favorites", "history"]) {
    for (const [key, row] of Object.entries(data[kind] || {})) {
      const item = kind === "favorites" ? row : row?.anime;
      const title = item?.russian || item?.name;
      if (typeof title !== "string") continue;
      const a = map.get(key) || {
        id: "pc-" + key.slice(0, 100),
        title: title.slice(0, 200),
        kind: "С компьютера",
      };
      if (kind === "history") {
        a.ep = String(Number(row.episode) || 1);
        a.ms = Math.floor(Math.max(0, Number(row.time) || 0) * 1000);
      }
      if (kind === "favorites") a.kind = "Избранное с ПК";
      map.set(key, a);
    }
  }
  imports = [...map.values()].slice(0, 1000);
  persist();
  library("import");
  $("report").textContent = "Импортировано тайтлов — " + imports.length;
}
$("load").onclick = () => $("backup").click();
$("backup").onchange = async () => {
  const f = $("backup").files[0];
  $("backup").value = "";
  if (!f) return;
  $("decrypt").hidden = true;
  $("report").textContent = "";
  backup = null;
  try {
    if (f.size > 53000000) throw Error();
    const b = new Uint8Array(await f.arrayBuffer());
    if (new TextDecoder().decode(b.slice(0, 7)) === "ANIKAI8") {
      backup = b;
      $("decrypt").hidden = false;
      return;
    }
    transfer(JSON.parse(new TextDecoder().decode(b)));
  } catch {
    $("report").textContent = "Проверьте размер и формат копии ANIKAI.";
  }
};
$("decrypt").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const sub = crypto.subtle,
      enc = new TextEncoder(),
      raw = backup;
    const secret = await sub.importKey(
      "raw",
      enc.encode($("pass").value),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    const key = await sub.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        iterations: 600000,
        salt: raw.slice(7, 23),
      },
      secret,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
    const plain = await sub.decrypt(
      {
        name: "AES-GCM",
        iv: raw.slice(23, 35),
        additionalData: enc.encode("ANIKAI8"),
      },
      key,
      raw.slice(35),
    );
    transfer(JSON.parse(new TextDecoder().decode(plain)).data);
    backup = null;
    $("decrypt").hidden = true;
  } catch {
    $("report").textContent =
      "Не удалось открыть копию. Проверьте пароль и файл.";
  } finally {
    $("pass").value = "";
  }
};
show("main");
