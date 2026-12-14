export function setupCinema(ctx) {
  const { $, video: v, state, button, el, notice } = ctx,
    p = state().settings,
    stage = $("playerStage"),
    next = $("upNext");
  const { d, content } = ctx.dialog("cinema", "Звук и изображение");
  const settings =
    p.cinema && typeof p.cinema === "object" ? p.cinema : (p.cinema = {});
  let audio,
    gain,
    compress,
    limiter,
    advance,
    sleepAt = 0,
    prefetch;
  const controls = {};
  for (const [key, name, min, max] of [
    ["boost", "Усиление звука", 100, 200],
    ["brightness", "Яркость", 30, 180],
    ["contrast", "Контраст", 30, 180],
    ["saturate", "Насыщенность", 0, 200],
  ]) {
    const label = el("label", "tuner"),
      amount = el("output"),
      slider = el("input");
    slider.type = "range";
    slider.min = min;
    slider.max = max;
    slider.value = settings[key] ?? 100;
    const update = () => {
      settings[key] = +slider.value;
      amount.textContent = slider.value + "%";
    };
    update();
    slider.oninput = () => {
      update();
      apply(true);
    };
    slider.onchange = ctx.save;
    label.append(name, slider, amount);
    content.append(label);
    controls[key] = slider;
  }
  const normalize = el("input"),
    ratio = el("select"),
    label = el("label"),
    auto = el("input");
  normalize.type = auto.type = "checkbox";
  normalize.checked = !!settings.normalize;
  auto.checked = !!settings.preload;
  label.append(normalize, " Выравнивание громкости");
  for (const [k, s] of [
    ["contain", "Исходные пропорции"],
    ["cover", "Заполнить экран"],
    ["16/9", "16∶9"],
    ["4/3", "4∶3"],
    ["21/9", "21∶9"],
  ])
    ratio.add(new Option(s, k));
  ratio.value = settings.ratio || "contain";
  const option = el("label");
  option.append(auto, " Заранее загрузить начало следующей серии");
  content.append(
    label,
    el("h3", "", "Формат кадра"),
    ratio,
    el(
      "p",
      "sub",
      "Усиление и нормализация используют Web Audio и требуют доступа к звуковой дорожке. Предзагрузка расходует трафик.",
    ),
    option,
  );
  for (const input of [normalize, ratio, auto])
    input.onchange = () => {
      settings.normalize = normalize.checked;
      settings.ratio = ratio.value;
      settings.preload = auto.checked;
      apply(true);
      ctx.save();
      if (!auto.checked) clearPrefetch();
    };
  content.append(
    button(
      "Сбросить",
      () => {
        for (const t of Object.values(controls)) {
          t.value = 100;
          t.oninput();
        }
        ratio.value = "contain";
        normalize.checked = false;
        ratio.onchange();
      },
      "restore-btn",
    ),
  );
  function apply(user = false) {
    v.style.filter =
      "brightness(" +
      settings.brightness +
      "%) contrast(" +
      settings.contrast +
      "%) saturate(" +
      settings.saturate +
      "%)";
    v.style.objectFit = ["contain", "cover"].includes(ratio.value)
      ? ratio.value
      : "fill";
    if (ratio.selectedIndex >= 2) {
      const rect = $("playerScreen").getBoundingClientRect(),
        [w, h] = ratio.value.split("/").map(Number);
      const width = Math.min(rect.width, (rect.height * w) / h);
      if (width) {
        v.style.width = width + "px";
        v.style.height = (width * h) / w + "px";
      }
    } else {
      v.style.width = "";
      v.style.height = "";
    }
    if (
      !audio &&
      (settings.normalize || settings.boost > 100) &&
      v.readyState >= 1
    ) {
      if (
        /^https?:/.test(v.currentSrc) &&
        new URL(v.currentSrc).origin !== location.origin &&
        !v.crossOrigin
      ) {
        if (user) notice("Источник не разрешил обработку звука");
        return;
      }
      try {
        const a = new AudioContext(),
          src = a.createMediaElementSource(v);
        audio = a;
        gain = a.createGain();
        compress = a.createDynamicsCompressor();
        limiter = a.createDynamicsCompressor();
        limiter.threshold.value = -2;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.15;
        src
          .connect(compress)
          .connect(gain)
          .connect(limiter)
          .connect(a.destination);
      } catch {
        notice("Аудиообработка недоступна");
        return;
      }
    }
    if (audio) {
      audio.resume().catch(() => {});
      compress.threshold.value = settings.normalize ? -30 : 0;
      compress.ratio.value = settings.normalize ? 5 : 1;
      compress.knee.value = 10;
      gain.gain.setTargetAtTime(settings.boost / 100, audio.currentTime, 0.02);
    }
  }
  new ResizeObserver(() => {
    if (ratio.selectedIndex >= 2) apply();
  }).observe($("playerScreen"));
  $("cinemaOpen").onclick = () => d.showModal();
  v.addEventListener("playing", () => apply());
  const mini = (on) => document.body.classList.toggle("mini", on);
  $("miniToggle").onclick = () => {
    if (!v.readyState) return notice("Сначала выберите видео");
    mini(true);
    ctx.changeView("catalog");
  };
  $("miniRestore").onclick = () => {
    mini(false);
    ctx.restorePlayer();
  };
  $("miniPlay").onclick = () =>
    v.paused ? v.play().catch(() => {}) : v.pause();
  $("miniClose").onclick = () => {
    mini(false);
    ctx.saveProgress(true);
    ctx.stopVideo();
  };
  const timer = ctx.dialog("timerDialog", "Остановить воспроизведение");
  function sleep(n) {
    sleepAt = n ? Date.now() + 60000 * n : 0;
    timer.d.close();
    tick();
  }
  function tick() {
    if (sleepAt && sleepAt <= Date.now()) {
      sleepAt = 0;
      cancel();
      v.pause();
      notice("Таймер сна сработал");
    }
    $("sleepTimer").textContent = sleepAt
      ? "Сон · " + Math.ceil((sleepAt - Date.now()) / 60000) + " мин"
      : "Таймер сна";
  }
  timer.content.classList.add("feature-actions");
  for (const n of [10, 20, 30, 45, 60, 90, 0])
    timer.content.append(button(n ? n + " мин" : "Выключить", () => sleep(n)));
  setInterval(tick, 1000);
  $("sleepTimer").onclick = () => timer.d.showModal();
  function key() {
    const s = state();
    return [s.current?.id, s.episode, s.selectedSource?.id].join(":");
  }
  function moments() {
    const box = $("moments");
    box.replaceChildren();
    const a = p.bookmarks?.[key()];
    if (!Array.isArray(a)) return;
    for (const mark of a) {
      if (!Number.isFinite(mark.t)) continue;
      box.append(
        button(
          Math.floor(mark.t / 60) +
            ":" +
            String(Math.floor(mark.t % 60)).padStart(2, "0") +
            " · " +
            mark.name,
          () => (v.currentTime = mark.t),
        ),
        button("×", () => {
          a.splice(a.indexOf(mark), 1);
          ctx.save();
          moments();
        }),
      );
    }
  }
  const m = ctx.dialog("markDialog", "Закладка"),
    name = el("input");
  name.maxLength = 50;
  name.placeholder = "Название момента";
  const submit = button("Сохранить", () => {
    p.bookmarks ??= {};
    const list = (p.bookmarks[key()] ??= []);
    list.push({ t: v.currentTime, name: name.value.trim() || "Момент" });
    list.sort((a, b) => a.t - b.t);
    ctx.save();
    moments();
    m.d.close();
  });
  m.content.classList.add("feature-actions");
  m.content.append(name, submit);
  name.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); submit.click(); }
  };
  $("moment").onclick = () => {
    if (!v.readyState) return notice("Нет видео");
    v.pause();
    name.value = "";
    m.d.showModal();
    name.focus();
  };
  $("saveShot").onclick = () => {
    if (!v.videoWidth) return notice("Кадр пока недоступен");
    try {
      const c = el("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      c.toBlob((blob) => {
        if (!blob) return;
        const a = el("a");
        a.href = URL.createObjectURL(blob);
        a.download = "ANIKAI-" + Date.now() + ".png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      });
    } catch {
      notice("Для этого видео снимок недоступен");
    }
  };
  function cancel() {
    clearInterval(advance);
    next.hidden = true;
  }
  v.addEventListener("play", cancel);
  function clearPrefetch() {
    prefetch?.abort();
    prefetch = null;
  }
  v.addEventListener("timeupdate", () => {
    if (
      !settings.preload ||
      prefetch ||
      p.lowPower ||
      v.paused ||
      !Number.isFinite(v.duration) ||
      v.duration - v.currentTime > 60
    )
      return;
    const s = state(),
      n = s.episode + 1;
    const list = ctx.sourcesForEpisode(
      s.sources,
      ctx.ids(),
      n,
      s.remoteEpisodes.find((e) => e.ordinal === n)?.sources || [],
    );
    const x =
      list.find((x) => x.studio === s.selectedSource?.studio) || list[0];
    if (!x || !/^https:/.test(x.url)) return;
    prefetch = new AbortController();
    const signal = prefetch.signal;
    const load = async (url, manifest) => {
      const r = await fetch(url, {
        headers: manifest ? {} : { Range: "bytes=0-524287" },
        credentials: "omit",
        signal,
        redirect: "error",
      });
      if (!r.ok || !r.body) return;
      const reader = r.body.getReader(),
        text = new TextDecoder();
      let total = 0,
        data = "";
      try {
        while (total < 524288) {
          const chunk = await reader.read();
          if (chunk.done) break;
          total += chunk.value.length;
          if (manifest) data += text.decode(chunk.value, { stream: true });
        }
      } finally {
        await reader.cancel();
      }
      return data;
    };
    (async () => {
      let u = x.variants?.[0]?.url || x.url;
      if (x.type === "hls")
        for (let i = 0; i < 2; i++) {
          const text = await load(u, true);
          const line = text
            ?.split(/\r?\n/)
            .find((l) => l.trim() && !l.startsWith("#"));
          if (!line) return;
          const target = new URL(line, u);
          if (
            target.protocol !== "https:" ||
            target.origin !== new URL(u).origin
          )
            return;
          u = target.href;
          if (!text.includes("#EXT-X-STREAM-INF")) break;
        }
      if (x.type !== "dash") await load(u, false);
    })().catch(() => {});
  });
  return {
    source(s) {
      moments();
      if (audio || s.url?.startsWith("anikai-media:"))
        v.crossOrigin = "anonymous";
      else v.removeAttribute("crossorigin");
    },
    stop() {
      cancel();
      clearPrefetch();
      $("moments").replaceChildren();
    },
    advance(n) {
      cancel();
      let left = 7;
      next.hidden = false;
      const run = () => {
        cancel();
        ctx.chooseEpisode(n, true);
      };
      const label = el("span");
      next.replaceChildren(
        label,
        button("Смотреть", run),
        button("Отмена", cancel),
      );
      const draw = () =>
        (label.textContent = "Серия " + n + " через " + left + " с");
      draw();
      advance = setInterval(() => {
        if (--left <= 0) run();
        else draw();
      }, 1000);
    },
  };
}
