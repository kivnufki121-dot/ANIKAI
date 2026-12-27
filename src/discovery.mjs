export function setupDiscovery(ctx) {
  const { $, el, state, button, cover, title, openAnime, seed, api } = ctx;
  const prefs = state().settings;
  const labels = {
    personal: "Рекомендуем вам",
    fresh: "Новые серии",
    today: "Сегодня по расписанию",
    top: "Топ-100",
    season: "Новинки сезона",
    favorites: "Избранное",
    films: "Фильмы",
    shuffle: "Случайная подборка",
  };
  let feed = prefs.startGrid !== true,
    home = false,
    catalog = [],
    timer,
    focus,
    background = "",
    once = false;
  const data = {};
  const order = () =>
    [
      ...new Set([
        ...(Array.isArray(prefs.rows) ? prefs.rows : []),
        ...Object.keys(labels),
      ]),
    ].filter((k) => Object.hasOwn(labels, k));
  const hidden = () => (Array.isArray(prefs.hideRows) ? prefs.hideRows : []);
  const box = $("shelves");
  const bg = el("div", "scene-art");
  document.body.prepend(bg);
  function art(a, img) {
    if (!a) return;
    const src = img?.getAttribute("src") || cover(a);
    background = src;
    bg.style.backgroundImage =
      src && prefs.sceneArt !== false
        ? "url(" + JSON.stringify(src) + ")"
        : "none";
    document.body.style.removeProperty("--accent");
    if (!src || !prefs.autoTint) return;
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.onload = () => {
      if (background !== src || !prefs.autoTint) return;
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 12;
        const p = c.getContext("2d");
        p.drawImage(probe, 0, 0, 12, 12);
        const pixels = p.getImageData(0, 0, 12, 12).data;
        let best = 0,
          tone = [161, 148, 253];
        for (let i = 0; i < pixels.length; i += 4) {
          const rgb = Array.from(pixels.slice(i, i + 3)),
            sat = Math.max(...rgb) - Math.min(...rgb);
          if (sat > best) {
            tone = rgb;
            best = sat;
          }
        }
        const mix =
          prefs.theme === "light"
            ? tone.map((v) => v * 0.55)
            : tone.map((v) => v * 0.48 + 129);
        document.body.style.setProperty(
          "--accent",
          "rgb(" + mix.join(" ") + ")",
        );
      } catch {}
    };
    probe.src = src;
  }
  for (const id of ["autoTint", "sceneArt"]) {
    const check = $(id);
    check.checked = id === "sceneArt" ? prefs[id] !== false : !!prefs[id];
    check.onchange = () => {
      prefs[id] = check.checked;
      ctx.save();
      art(...(focus || []));
    };
  }
  $("theme").addEventListener("change", () => art(...(focus || [])));
  function editor() {
    const list = $("shelfEditor");
    list.replaceChildren();
    order().forEach((key, i) => {
      const row = el("div", "row-controls"),
        label = el("label"),
        check = el("input");
      check.type = "checkbox";
      check.checked = !hidden().includes(key);
      check.onchange = () => {
        prefs.hideRows = check.checked
          ? hidden().filter((k) => k !== key)
          : [...hidden(), key];
        ctx.save();
        paint();
      };
      label.append(check, " " + labels[key]);
      row.append(label);
      for (const dir of [-1, 1]) {
        let b = button(dir < 0 ? "↑" : "↓", () => {
          const a = order();
          a.splice(i, 1);
          a.splice(i + dir, 0, key);
          prefs.rows = a;
          ctx.save();
          editor();
          paint();
        });
        b.disabled = !order()[i + dir];
        b.setAttribute(
          "aria-label",
          labels[key] + (dir < 0 ? " выше" : " ниже"),
        );
        row.append(b);
      }
      list.append(row);
    });
  }
  editor();
  function mode() {
    const active =
      feed &&
      home &&
      state().view === "catalog" &&
      !$("studioPage").value &&
      $("sort").value === "popularity" &&
      $("provider").value === "all";
    document.body.classList.toggle("feed-mode", active);
    $("discoverTab").classList.toggle("active", active);
    const tab = document.querySelector('.nav-links [data-view="catalog"]');
    tab.classList.toggle("active", !active && state().view === "catalog");
    if (active) {
      tab.removeAttribute("aria-current");
      $("discoverTab").setAttribute("aria-current", "page");
    } else $("discoverTab").removeAttribute("aria-current");
    box.hidden = !active;
    if (active) {
      $("heading").textContent = "Популярное";
      fetchExtras();
    } else if (
      state().view === "catalog" &&
      $("heading").textContent === "Популярное"
    )
      $("heading").textContent = "Каталог аниме";
  }
  function choose(on) {
    feed = on;
    prefs.startGrid = !on;
    ctx.save();
  }
  $("discoverTab").onclick = () => {
    choose(true);
    if (state().view !== "catalog") ctx.changeView("catalog");
    $("resetFilters").click();
    window.scrollTo(0, 0);
  };
  document
    .querySelector(".logo")
    .addEventListener("click", () => choose(true), true);
  document
    .querySelector('.nav-links [data-view="catalog"]')
    .addEventListener("click", () => choose(false), true);
  const arrow = (rail, dir) =>
    button(
      dir < 0 ? "‹" : "›",
      () =>
        rail.scrollBy({
          left: dir * rail.clientWidth * 0.85,
          behavior: prefs.reduceMotion ? "instant" : "smooth",
        }),
      "glide",
    );
  const popular = $("cards");
  const control = el("span", "rail-arrows");
  control.append(arrow(popular, -1), arrow(popular, 1));
  $("catalogHeading").append(control);
  for (const b of control.children)
    b.setAttribute(
      "aria-label",
      b.textContent === "‹" ? "Назад по ленте" : "Вперёд по ленте",
    );
  function poster(a, i, k) {
    const b = button("", () => openAnime(a), "shelf-card"),
      frame = el("span", "shelf-img");
    const u = cover(a);
    frame.textContent = title(a);
    if (u) {
      const img = el("img");
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.src = u;
      img.onerror = () => img.remove();
      frame.append(img);
    }
    const hint =
      k === "top"
        ? String(i + 1)
        : a.caption ||
          (a.episodes_aired
            ? "Серия " + a.episodes_aired
            : a.score > 0
              ? "★ " + Number(a.score).toFixed(1)
              : "");
    if (hint) frame.append(el("b", "shelf-mark", hint));
    b.append(frame, el("span", "shelf-name", title(a)));
    b.title = title(a);
    return b;
  }
  function paint() {
    if (box.hidden) return;
    const { favorites, library, history } = state(),
      all = ctx.pool(),
      now = new Date(),
      start = new Date(
        now.getFullYear(),
        Math.floor(now.getMonth() / 3) * 3,
        1,
      ),
      end = new Date(start);
    end.setMonth(end.getMonth() + 3);
    const rows = {
      personal:
        ctx.personal?.(all) ||
        ctx.recommend(all, {
          favorites,
          library,
          history,
          links: prefs.confirmedLinks,
        }),
      favorites: Object.values(favorites),
      top:
        data.top ||
        all.filter((a) => a.score > 0).sort((a, b) => b.score - a.score),
      today: data.today || [],
      fresh: data.fresh || catalog.filter((a) => a.status === "ongoing"),
      films: data.films || all.filter((a) => a.kind === "movie"),
      season: (data.season || all).filter(
        (a) =>
          Date.parse(a.aired_on) >= +start && Date.parse(a.aired_on) < +end,
      ),
      shuffle: all
        .filter((a) => a.status !== "anons")
        .sort(
          (a, b) =>
            Math.sin((Number(a.id) || 1) + day) -
            Math.sin((Number(b.id) || 1) + day),
        )
        .slice(0, 10),
    };
    const old = Object.fromEntries(
      [...box.querySelectorAll(".shelf")].map((x) => [
        x.dataset.key,
        x.scrollLeft,
      ]),
    );
    const frag = document.createDocumentFragment();
    for (const key of order()) {
      if (hidden().includes(key)) continue;
      const items = [
        ...new Map(
          rows[key].filter((a) => a?.id).map((a) => [a.id, a]),
        ).values(),
      ];
      if (!items.length) continue;
      const row = el("section", "shelf-block"),
        bar = el("div", "shelf-head"),
        rail = el("div", "shelf");
      rail.dataset.key = key;
      const name =
        key === "top" && items.length < 100
          ? "По рейтингу"
          : key === "fresh" && !data.fresh
            ? "Сейчас выходят"
            : labels[key];
      bar.append(el("h2", "", name));
      for (const dir of [-1, 1]) {
        const b = arrow(rail, dir);
        b.setAttribute("aria-label", name + (dir < 0 ? " назад" : " дальше"));
        bar.append(b);
      }
      for (const [i, a] of items.slice(0, key === "top" ? 100 : 24).entries())
        rail.append(poster(a, i, key));
      row.append(bar, rail);
      frag.append(row);
    }
    box.replaceChildren(frag);
    for (const r of box.querySelectorAll(".shelf"))
        if (old[r.dataset.key]) r.scrollLeft = old[r.dataset.key];
  }
  const day = Math.floor(Date.now() / 86400000);
  async function fetchExtras() {
    if (once || !api?.catalog || prefs.lowPower) return;
    once = true;
    const fill = (k, rows) => {
      if (!rows?.length) return;
      data[k] = rows;
      ctx.emit("candidates", rows);
      clearTimeout(timer);
      timer = setTimeout(paint, 140);
    };
    setTimeout(async () => {
      if (box.hidden) {
        once = false;
        return;
      }
      if (api.calendar)
        api
          .calendar()
          .then((r) =>
            fill(
              "today",
              r.items
                .filter(
                  (x) =>
                    new Date(x.at).toDateString() === new Date().toDateString(),
                )
                .map((x) => ({
                  ...x.anime,
                  caption: new Date(x.at).toLocaleTimeString("ru-RU", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })),
            ),
          )
          .catch(() => {});
      if (api.libriaCatalog)
        api
          .libriaCatalog({ page: 1, limit: 18 })
          .then((r) => fill("fresh", r.list || r))
          .catch(() => {});
      try {
        const ranked = await api.catalog({
          order: "ranked",
          limit: 50,
          page: 1,
        });
        fill("top", ranked);
        if (ranked.length === 50)
          fill("top", [
            ...ranked,
            ...(await api.catalog({ order: "ranked", limit: 50, page: 2 })),
          ]);
        fill(
          "films",
          await api.catalog({ kind: "movie", order: "popularity", limit: 18 }),
        );
        fill(
          "season",
          await api.catalog({
            order: "aired_on",
            status: "ongoing",
            limit: 50,
          }),
        );
      } catch {}
    }, 1600);
  }
  return {
    home(on) {
      home = on;
      mode();
    },
    cards(list) {
      catalog = list;
      mode();
      paint();
    },
    favorite() {
      paint();
    },
    detail(a) {
      focus = [a];
      art(a);
    },
    feature(a, img) {
      focus = [a, img];
      art(a, img);
    },
    view(v) {
      if (v !== "catalog") {
        bg.style.backgroundImage = "none";
        box.hidden = true;
        document.body.classList.remove("feed-mode");
        $("discoverTab").classList.remove("active");
      }
    },
    repaint: paint,
  };
}
