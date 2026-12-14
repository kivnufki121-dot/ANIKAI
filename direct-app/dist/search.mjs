const fixedStudios = {
  "Wit Studio": 858,
  Madhouse: 11,
  Bones: 4,
  ufotable: 43,
  MAPPA: 569,
  "Toei Animation": 18,
  "Studio Pierrot": 1,
  "A-1 Pictures": 56,
  "CoMix Wave Films": 291,
  "Studio Ghibli": 21,
  Sunrise: 14,
  CloverWorks: 1835,
  "Tezuka Productions": 200,
};
export function nearTitle(a, q) {
  const norm = (s) =>
    String(s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  q = norm(q);
  if (!q) return 0;
  let rank = 0;
  for (const x of [a.russian, a.name, a.english, a.japanese, a.synonyms]
    .flat()
    .filter((x) => typeof x === "string")) {
    const t = norm(x);
    if (t === q) return 9;
    if (t.includes(q)) {
      rank = Math.max(rank, t.startsWith(q) ? 7 : 6);
      continue;
    }
    if (q.length < 4 || q.length > 48) continue;
    const max = q.length >= 8 ? 2 : 1;
    for (const z of [t.slice(0, q.length), ...t.split(" "), t]) {
      if (Math.abs(q.length - z.length) > max) continue;
      let costs = Array.from({ length: z.length + 1 }, (_, i) => i);
      for (let i = 0; i < q.length; i++) {
        const old = costs;
        costs = [i + 1];
        for (let j = 0; j < z.length; j++)
          costs.push(
            Math.min(
              old[j + 1] + 1,
              costs[j] + 1,
              old[j] + Number(q[i] !== z[j]),
            ),
          );
      }
      if (costs.at(-1) <= max) rank = Math.max(rank, 4 - costs.at(-1));
    }
  }
  return rank;
}
export function setupSearch(ctx) {
  const { $, api, state, pool, el, button, title, cover, openAnime } = ctx,
    p = state().settings,
    search = $("search");
  const aliases = new Map(ctx.seed.map((a) => [String(a.id), a]));
  const extra = new Map(),
    studios = new Map(Object.entries(fixedStudios));
  const all = () => [
    ...new Map(
      [...extra.values(), ...pool()]
        .map((a) => ({ ...aliases.get(String(a.id)), ...a }))
        .map((a) => [String(a.id), a]),
    ).values(),
  ];
  const sug = el("div", "suggestions");
  sug.id = "suggestions";
  document.body.append(sug);
  search.setAttribute("aria-controls", "suggestions");
  let timer,
    index = -1,
    stamp = 0;
  function close() {
    sug.hidden = true;
    index = -1;
    clearTimeout(timer);
    search.setAttribute("aria-expanded", "false");
  }
  close();
  function remember(q) {
    if (q.trim()) {
      p.recentSearch = [
        q,
        ...(Array.isArray(p.recentSearch) ? p.recentSearch : []),
      ]
        .filter((s, i, a) => typeof s === "string" && a.indexOf(s) === i)
        .slice(0, 12);
      ctx.save();
    }
  }
  function suggest() {
    const q = search.value.trim();
    sug.replaceChildren();
    index = -1;
    const rect = $("searchForm").getBoundingClientRect();
    sug.style.top = rect.bottom + 6 + "px";
    sug.style.left =
      Math.max(
        8,
        Math.min(innerWidth - Math.min(innerWidth - 16, 410) - 8, rect.left),
      ) + "px";
    if (!q) {
      const history = Array.isArray(p.recentSearch) ? p.recentSearch : [];
      if (!history.length) return close();
      for (const text of history.slice(0, 6))
        sug.append(
          button("↶  " + text, () => {
            search.value = text;
            $("searchForm").requestSubmit();
          }),
        );
      sug.append(
        button("Очистить историю", () => {
          p.recentSearch = [];
          ctx.save();
          close();
        }),
      );
    } else {
      const rows = all()
        .map((a) => [a, nearTitle(a, q)])
        .filter((x) => x[1])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);
      if (!rows.length) return close();
      for (const [a, rank] of rows) {
        const b = button("", () => {
          remember(q);
          close();
          openAnime(a);
        });
        const img = el("img");
        img.alt = "";
        if (cover(a)) img.src = cover(a);
        img.onerror = () => (img.hidden = true);
        const label = el("span", "", title(a));
        label.append(
          el(
            "small",
            "sub",
            (rank < 5 ? "Возможно, вы искали · " : "") + ctx.info(a),
          ),
        );
        b.append(img, label);
        sug.append(b);
      }
    }
    sug.hidden = false;
    search.setAttribute("aria-expanded", "true");
  }
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(suggest, 100);
  });
  search.addEventListener("focus", suggest);
  search.addEventListener("keydown", (e) => {
    if (sug.hidden) return;
    const bs = [...sug.children];
    if (["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      index =
        ((index < 0 && e.key === "ArrowUp" ? 0 : index) +
          (e.key === "ArrowUp" ? -1 : 1) +
          bs.length) %
        bs.length;
      bs.forEach((b, i) => b.classList.toggle("active", i === index));
      bs[index].scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter" && index >= 0) {
      e.preventDefault();
      bs[index].click();
    }
    if (e.key === "Escape") close();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!sug.contains(e.target) && e.target !== search) close();
  });
  window.addEventListener("resize", close);
  function names() {
    const l = $("studioNames");
    l.replaceChildren(
      ...[...studios.keys()].sort().map((s) => new Option(s, s)),
    );
  }
  names();
  let resolved = false;
  $("studioSearch").onfocus = async () => {
    if (resolved || !api?.studios) return;
    try {
      for (const r of await api.studios()) studios.set(r.name, r.id);
      names();
      resolved = true;
    } catch {}
  };
  const id = () =>
    [...studios].find(
      ([name]) =>
        name.toLowerCase() === $("studioSearch").value.trim().toLowerCase(),
    )?.[1];
  const limits = [
    "studioSearch",
    "minScore",
    "maxEpisodes",
    "maxDuration",
    "noWatched",
  ];
  const active = () =>
    limits.some((k) => (k === "noWatched" ? $(k).checked : $(k).value));
  for (const k of limits)
    $(k).onchange = () => {
      if (!$(k).checkValidity()) return $(k).reportValidity();
      if (id() || +$("minScore").value) {
        $("provider").value = "shiki";
        $("studioPage").value = "";
      }
      $("precisionHint").textContent = id()
        ? "Студия учитывается на всех страницах Shikimori."
        : $("studioSearch").value
          ? "Выберите студию из подсказок для поиска по всему каталогу."
          : "Фильтр по числу и длительности серий применяется на текущей странице.";
      ctx.changeView("catalog", search.value);
    };
  const genres = (a) =>
    (a.genres || [])
      .flatMap((g) => [g.name, g.russian, g.key])
      .filter(Boolean)
      .map((s) => s.toLowerCase());
  function likeness(a, b) {
    const g = new Set(genres(a));
    return (
      new Set(genres(b).filter((x) => g.has(x))).size +
      Number(ctx.studioNames(a).some((x) => ctx.studioNames(b).includes(x)))
    );
  }
  ctx.personal = (list) => {
    const { library, favorites, history } = state(),
      bad = Object.values(library)
        .filter(
          (x) =>
            x && (x.status === "Брошено" || (x.rating > 0 && x.rating <= 4)),
        )
        .slice(-20);
    const rows = ctx.recommend(
      list,
      { library, favorites, history, links: p.confirmedLinks },
      80,
    );
    for (const r of rows)
      r.affinity -= bad.reduce(
        (s, x) => s + likeness(x.anime || {}, r) * 0.35,
        0,
      );
    return rows.sort((a, b) => b.affinity - a.affinity).slice(0, 24);
  };
  const { content, d } = ctx.dialog("selection", "Подборки");
  function display(rows, box = content) {
    if (!rows.length)
      box.append(el("p", "sub", "В доступной подборке совпадений пока нет."));
    for (const a of rows) {
      const b = button(
        "",
        () => {
          d.close();
          openAnime(a);
        },
        "pick-title",
      );
      const img = el("img");
      img.alt = "";
      if (cover(a)) img.src = cover(a);
      const label = el("span", "", title(a));
      label.append(el("small", "sub", ctx.info(a)));
      b.append(img, label);
      box.append(b);
    }
  }
  function show(label) {
    close();
    stamp++;
    d.querySelector("h2").textContent = label;
    content.replaceChildren();
    d.showModal();
  }
  const similar = (a) =>
    all()
      .filter((b) => b.id !== a?.id && likeness(a, b))
      .sort((x, y) => likeness(a, y) - likeness(a, x))
      .slice(0, 15);
  $("similarOpen").onclick = () => {
    show("Похоже на «" + title(state().current) + "»");
    display(similar(state().current));
  };
  $("byMood").onclick = () => {
    show("Выберите настроение");
    const bar = el("div", "feature-actions"),
      out = el("div");
    content.append(bar, out);
    const last = Object.values(state().history).sort(
      (a, b) => b.updated - a.updated,
    )[0]?.anime;
    for (const [label, re] of [
      ["Посмеяться", /comedy|комедия/],
      ["Погрустить", /drama|драма/],
      ["Захватывающий сюжет", /thriller|action|экшен|детектив/],
      ["Расслабиться", /slice|повседневность|приключения|adventure/],
      ["Романтика", /romance|романтика/],
      ["За один вечер", null],
      ["Как последнее", false],
    ]) {
      const b = button(label, () => {
        for (const x of bar.children) x.classList.toggle("active", b === x);
        out.replaceChildren();
        if (re === false && !last) {
          out.textContent = "Сначала посмотрите тайтл.";
          return;
        }
        const rows =
          re === false
            ? similar(last)
            : ctx.personal(
                all().filter((a) =>
                  re
                    ? genres(a).some((x) => re.test(x))
                    : a.kind === "movie" ||
                      (a.duration &&
                        a.episodes &&
                        a.episodes * a.duration <= 240),
                ),
              );
        display(rows, out);
      });
      bar.append(b);
    }
    bar.firstChild.click();
  };
  $("franchiseOpen").onclick = async () => {
    const a = state().current,
      k = Number.isInteger(a.id) ? a.id : a.shikimoriId;
    show("Порядок просмотра");
    const seq = stamp;
    const hint = el("p", "sub", "Проверяем связи сезонов…"),
      first = el("div");
    content.append(hint, first);
    display([a], first);
    if (!k || !api?.related) {
      hint.textContent =
        "Для загрузки связей нужна сеть и идентификатор Shikimori.";
      return;
    }
    try {
      const g = ctx.relationGroups(await api.related(k));
      const extras = [...g.other];
      const valid = () => seq === stamp && d.open;
      const chain = await ctx.traceSeasonChain(
        a,
        g,
        async (id) => {
          const r = await api.related(id);
          extras.push(...ctx.relationGroups(r).other);
          return r;
        },
        { isCurrent: valid, verifyReciprocal: true, maxSteps: 12 },
      );
      if (!valid()) return;
      const main = [...chain.before, a, ...chain.after],
        seen = new Set(main.map((a) => a.id));
      hint.textContent =
        "Основная линия по связям Shikimori. " + chain.notes.join(" · ");
      first.replaceChildren();
      display(main, first);
      const other = [
        ...new Map(
          [...g.before, ...g.after, ...extras].map((x) => [
            x.anime.id,
            x.anime,
          ]),
        ).values(),
      ]
        .filter((a) => !seen.has(a.id))
        .sort((a, b) =>
          String(a.aired_on || "9999").localeCompare(
            String(b.aired_on || "9999"),
          ),
        );
      if (other.length) {
        content.append(el("h3", "", "Другие части по дате выхода"));
        display(other);
      }
    } catch {
      hint.textContent = "Не удалось загрузить связи. Попробуйте позже.";
    }
  };
  return {
    detail(a) {
      close();
      for (const k of ["franchiseOpen", "similarOpen"]) $(k).hidden = !!a.demo;
    },
    query(q) {
      close();
      remember(q);
    },
    view() {
      close();
    },
    params(params) {
      if (id()) params.set("studio", id());
      if (+$("minScore").value >= 1)
        params.set("score", Math.min(9, Math.floor(+$("minScore").value)));
    },
    candidates(rows) {
      if (extra.size > 500) extra.clear();
      for (const a of rows) if (a?.id) extra.set(a.id, a);
    },
    reset() {
      for (const k of limits)
        if (k === "noWatched") $(k).checked = false;
        else $(k).value = "";
      $("precisionHint").textContent =
        "Фильтры по числу и длительности серий используют доступные данные страницы.";
    },
    filter(list) {
      const s = state();
      if (s.view !== "catalog" || !active()) return list;
      const studio = $("studioSearch").value.trim().toLowerCase(),
        max = +$("maxEpisodes").value,
        dur = +$("maxDuration").value,
        min = +$("minScore").value;
      return list.filter(
        (a) =>
          (!studio ||
            (id() && !a.local && $("provider").value !== "libria") ||
            ctx.studioNames(a).some((t) => t.toLowerCase().includes(studio))) &&
          (!min || +a.score >= min) &&
          (!max || (a.episodes > 0 && a.episodes <= max)) &&
          (!dur || (a.duration > 0 && a.duration <= dur)) &&
          (!$("noWatched").checked ||
            !(
              s.library[a.id]?.status === "Просмотрено" ||
              s.history[a.id]?.watched
            )),
      );
    },
  };
}
