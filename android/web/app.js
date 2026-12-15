"use strict";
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
const time = (ms) =>
  Math.floor(ms / 60000) +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");
async function details(a) {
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
    box.append(find, local);
    if (a.ep)
      box.append(
        el("p", "Сохранено на ПК · Серия " + a.ep + " · " + time(a.ms || 0)),
      );
    else
      box.append(
        el(
          "p",
          "Для онлайн-просмотра выберите подходящий релиз в каталоге AniLiberty.",
        ),
      );
    return;
  }
  const pane = el("div", null, "panel pad");
  pane.append(el("p", "Загружаем серии…"));
  box.append(pane, local);
  try {
    const r = await get("releases/" + a.id.slice(3));
    if (seq !== sequence || selected !== a || tab !== "detail") return;
    if ("al-" + r.id !== a.id) throw Error();
    pane.replaceChildren();
    if (r.is_blocked_by_geo || r.is_blocked_by_copyrights) {
      pane.append(el("p", "Поставщик ограничил просмотр этого релиза."));
      return;
    }
    // Automatically discover external provider pages; these are not verified audio streams.
    if (Number.isSafeInteger(r.shikimori?.id) && r.shikimori.id > 0) {
      const external = el("div", null, "panel pad");
      const info = el("p", "Ищем официальные площадки…");
      info.setAttribute("role", "status");
      external.append(el("h3", "Другие площадки и озвучки"), info);
      box.append(external);
      const names = {"deep-ent.ru":"DEEP","kinopoisk.ru":"Кинопоиск","ivi.ru":"Иви","okko.tv":"Okko","crunchyroll.com":"Crunchyroll","netflix.com":"Netflix","amediateka.ru":"Амедиатека","wink.ru":"Wink","kion.ru":"KION"};
      void get("official/" + r.shikimori.id).then(rows => {
        if (seq !== sequence || selected !== a || tab !== "detail") return;
        const seen = new Set();
        for (const row of (Array.isArray(rows) ? rows.slice(0,200) : [])) {
          try {
            const u = new URL(row?.url);
            const host = u.hostname.replace(/^www\./,"");
            if (u.protocol !== "https:" || u.username || u.password || u.port || u.pathname === "/" || !Object.hasOwn(names,host) || seen.has(u.href)) continue;
            seen.add(u.href);
            external.append(button(names[host]+" · открыть сайт ↗",()=>native("official",{url:u.href}),"wide"));
            if(seen.size===15)break;
          } catch {}
        }
        info.textContent = seen.size ? "Найдены страницы по ID сезона. Наличие нужной озвучки и условия просмотра уточняются на площадке." : "В каталоге нет подтверждённых ссылок на другие площадки.";
      }).catch(()=>{if(seq===sequence && selected===a)info.textContent="Не удалось проверить другие площадки."});
    }
    // Search only by verified season ID; never infer or fabricate stream URLs.
    if (Number.isSafeInteger(r.shikimori?.id) && r.shikimori.id > 0) {
      const editions = el("div", null, "panel pad");
      const status = el("p", "Другие версии того же сезона, если опубликованы поставщиком.");
      status.setAttribute("role", "status");
      const find = button("Найти другие версии озвучки", async () => {
        find.disabled = true;
        status.textContent = "Проверяем совпадения…";
        try {
          const result = await get("catalog?page=1&q=" + encodeURIComponent(a.title.slice(0, 140)));
          const ids = [...new Set((Array.isArray(result.data) ? result.data : [])
            .filter(x => x?.shikimori?.id === r.shikimori.id && Number.isSafeInteger(x.id) && x.id > 0 && x.id !== r.id && !x.is_blocked_by_geo && !x.is_blocked_by_copyrights)
            .map(x => x.id))].slice(0, 3);
          const results = await Promise.allSettled(ids.map(id => get("releases/" + id)));
          if (seq !== sequence || selected !== a || tab !== "detail") return;
          const verified = results.flatMap((item,i) => {
            const x = item.value;
            return item.status === "fulfilled" && x?.id === ids[i] && x.shikimori?.id === r.shikimori.id && !x.is_blocked_by_geo && !x.is_blocked_by_copyrights && Array.isArray(x.episodes) && x.episodes.some(e=>[480,720,1080].some(h=>e["hls_"+h])) && normalize(x) ? [normalize(x)] : [];
          });
          status.textContent = verified.length ? "Доступные версии AniLiberty (название релиза не гарантирует другой дубляж):" : "В проверенной части каталога других доступных версий не найдено.";
          if (verified.length) {
            const pick = selectChoice(editions,"dubEdition","Версия озвучки / релиза",[[a.id,a.title+" · текущая"],...verified.map(x=>[x.id,x.title+" · #"+x.id.slice(3)])],()=>{});
            editions.append(button("Открыть выбранную версию",()=>{
              const next=verified.find(x=>x.id===pick.value);
              if(next) details(next);
            }));
            find.hidden=true;
          }
        } catch { status.textContent = "Не удалось проверить другие версии. Повторите позже."; }
        finally { find.disabled = false; }
      }, "wide");
      editions.append(status,find);
      box.append(editions);
      find.click();
    }
    const episodes = (Array.isArray(r.episodes) ? r.episodes : [])
      .filter(
        (e) =>
          Number(e.ordinal) > 0 && [480, 720, 1080].some((h) => e["hls_" + h]),
      )
      .sort((x, y) => x.ordinal - y.ordinal);
    if (!episodes.length) {
      pane.append(el("p", "У релиза пока нет доступных серий."));
      return;
    }
    const old = previous(a.id);
    const ep = selectChoice(
      pane,
      "episode",
      "Серия",
      episodes.map((e) => [
        e.ordinal,
        e.ordinal + (e.name ? " · " + e.name : ""),
      ]),
      refresh,
    );
    if (old && episodes.some((e) => String(e.ordinal) === String(old.ep)))
      ep.value = String(old.ep);
    const quality = selectChoice(pane, "quality", "Качество", [], () => {});
    const play = button(
      null,
      () => {
        const item = episodes[ep.selectedIndex],
          url = item["hls_" + quality.value];
        native("watch", {
          id: a.id,
          title: a.title,
          url,
          ep: ep.value,
          ms: offset(),
        });
      },
      "wide primary",
    );
    const offset = () => {
      const latest = previous(a.id);
      return latest && String(latest.ep) === ep.value ? latest.ms : 0;
    };
    function refresh() {
      const e = episodes[ep.selectedIndex];
      const heights = [720, 1080, 480].filter((h) => e["hls_" + h]);
      quality.replaceChildren(...heights.map((h) => new Option(h + "p", h)));
      play.textContent = offset()
        ? "Продолжить с " + time(offset())
        : "Смотреть";
      play.prepend(icon("play"));
    }
    refresh();
    pane.append(play);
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
  persist();
  recent();
  if (tab === "mine") library();
  if (
    tab === "detail" &&
    selected?.id === v.id &&
    $("episode")?.value === v.ep
  ) {
    const play = $("detail").querySelector("button.primary");
    if (play) {
      play.textContent = v.finished ? "Смотреть" : "Продолжить с " + time(v.ms);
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
