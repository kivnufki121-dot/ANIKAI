export function detectEpisodes(files) {
  const ns = files.map((f) => {
    const base = f.name
      .replace(/\.[^.]+$/, "")
      .replace(/\[[^\]]*(?:1080|720|2160|x264|x265)[^\]]*\]/gi, "")
      .trim();
    const m =
      base.match(
        /(?:s\d{1,2}e|(?:^|[\s._-])(?:e(?:p(?:isode)?)?|серия)[\s._-]*)(\d{1,4})(?!\d)/i,
      ) || base.match(/(?:^|[\s._-])(\d{1,3})$/);
    return m ? Number(m[1]) : 0;
  });
  return ns.length && ns.every((n) => n > 0) && new Set(ns).size === ns.length
    ? ns
    : null;
}
export function directVideos(list) {
  return list.flatMap((s) =>
    [s, ...(Array.isArray(s.variants) ? s.variants : [])]
      .filter((v) =>
        /^https:\/\/[^?#]+\.(mp4|webm|mov|m4v|ogv)(?:\?|$)/i.test(v.url || ""),
      )
      .map((v) => ({
        url: v.url,
        name: s.studio || s.name || "Видео",
        height: v.height || 0,
      })),
  );
}
export function setupDownloads(ctx) {
  const { $, api, state, el, button } = ctx,
    { d, content } = ctx.dialog("downloadDialog", "Загрузки");
  const options = el("div", "feature-actions"),
    hint = el("p", "sub"),
    box = el("div"),
    total = el("p", "sub");
  content.append(options, hint, total, box);
  const status = {
    queued: "В очереди",
    running: "Загружается",
    ready: "На диске",
    paused: "На паузе",
    error: "Ошибка",
  };
  let busy = false,
    latest = [],
    timer;
  const watched = (j) => {
    const i = j.key.lastIndexOf(":");
    return state().history[j.key.slice(0, i)]?.episodes?.[j.key.slice(i + 1)]
      ?.watched;
  };
  const mb = (n) => (n / 1048576).toFixed(1) + " МБ";
  function render(rows) {
    const n = rows.reduce((s, j) => s + j.done, 0);
    total.textContent = rows.length
      ? rows.length + " файлов · " + mb(n)
      : "Очередь пуста";
    box.replaceChildren();
    const old = rows.filter((j) => j.local && watched(j));
    if (old.length)
      box.append(
        button("Удалить просмотренные (" + old.length + ")", async () => {
          if (
            confirm(
              "Удалить с диска просмотренные загрузки (" + old.length + ")?",
            )
          )
            for (const j of old) await sync("remove", j.id);
        }),
      );
    for (const j of rows) {
      const row = el("div", "download-line"),
        meter = el("progress");
      meter.max = j.total || 1;
      meter.value = j.done;
      row.append(
        el("strong", "", j.title + " · " + j.name),
        meter,
        el(
          "span",
          "sub",
          status[j.state] +
            " · " +
            mb(j.done) +
            (j.total ? " / " + mb(j.total) : "") +
            " " +
            (j.error || ""),
        ),
      );
      if (j.state !== "ready") {
        const run = ["queued", "running"].includes(j.state);
        row.append(
          button(run ? "Пауза" : "Продолжить", () =>
            sync(run ? "pause" : "resume", j.id),
          ),
        );
      }
      if (j.state !== "running")
        row.append(
          button("Удалить", () => {
            if (confirm("Удалить с диска «" + j.title + "»?"))
              sync("remove", j.id);
          }),
        );
      box.append(row);
    }
  }
  async function sync(cmd = "list", value) {
    if (busy) return;
    busy = true;
    try {
      latest = await api.downloads(cmd, value);
      const sources = state().sources;
      let changed = false;
      for (const [key, list] of Object.entries(sources)) {
        if (!Array.isArray(list)) continue;
        const keep = list.filter(
          (r) =>
            !r.downloadId ||
            cmd !== "remove" ||
            r.downloadId !== value ||
            latest.some((j) => j.local && j.id === r.downloadId),
        );
        if (keep.length !== list.length) {
          changed = true;
          if (keep.length) sources[key] = keep;
          else delete sources[key];
        }
      }
      for (const j of latest)
        if (j.local && !sources[j.key]?.some((r) => r.id === j.id)) {
          (sources[j.key] ??= []).push({
            id: j.id,
            name: "Офлайн · " + j.name,
            studio: j.name,
            type: "file",
            provider: "Загрузки",
            url: j.local,
            downloadId: j.id,
          });
          changed = true;
        }
      if (changed) {
        await ctx.put("sources", sources);
        ctx.refreshCurrentSources();
      }
      if (d.open) render(latest);
      clearInterval(timer);
      if (latest.some((j) => ["running", "queued"].includes(j.state)))
        timer = setInterval(() => sync(), 1250);
    } catch (e) {
      hint.textContent = e.message;
    } finally {
      busy = false;
    }
  }
  function show(detail) {
    options.replaceChildren();
    d.showModal();
    hint.textContent = api?.downloads
      ? "В очереди доступны прямые ссылки на видео, которые разрешено сохранять."
      : "Для загрузки нужна настольная версия.";
    if (!api?.downloads) return;
    if (detail) {
      const { current, episode, sources } = state(),
        ids = ctx.ids(),
        videos = directVideos(ctx.activeSources()),
        select = el("select");
      select.setAttribute("aria-label", "Файл и качество");
      videos.forEach((v, i) =>
        select.append(
          new Option(
            v.name + " · " + (v.height ? v.height + "p" : "Оригинал"),
            i,
          ),
        ),
      );
      function add(batch) {
        const chosen = videos[Number(select.value)],
          out = [];
        for (const ep of batch ? ctx.episodeList() : [{ ordinal: episode }]) {
          const n = ep.ordinal,
            v =
              n === episode
                ? chosen
                : directVideos(
                    ctx.sourcesForEpisode(sources, ids, n, ep.sources || []),
                  ).find(
                    (x) => x.name === chosen.name && x.height === chosen.height,
                  );
          if (v)
            out.push({
              url: v.url,
              key: current.id + ":" + n,
              title: ctx.title(current) + " · Серия " + n,
              name: v.name + (v.height ? " " + v.height + "p" : ""),
            });
        }
        sync("add", out);
      }
      if (videos.length)
        options.append(
          select,
          button("Серия " + episode, () => add(false), "primary"),
          button("Доступный сезон", () => add(true)),
        );
      else
        hint.textContent =
          "Добавьте прямой HTTPS-источник MP4, M4V, WebM, MOV или OGV. HLS и DASH доступны для просмотра онлайн.";
    }
    sync();
  }
  $("downloadMenu").onclick = () => show(false);
  $("downloadOpen").onclick = () => show(true);
  return {
    ready() {
      if (api?.downloads) sync();
    },
    detail(a) {
      $("downloadOpen").hidden = !!a.demo;
    },
  };
}
