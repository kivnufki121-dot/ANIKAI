import { setupUpdates } from "./updates.mjs";
import { setupVoiceLibrary } from "./voice-library.mjs";
import {
  voiceStudio,
  favoriteVoiceSource,
  audioTitle,
  renderVoicePages,
} from "./voices.mjs";
import {
  appVersion,
  offlineTitles,
  filterOffline,
  diagnosticReport,
  parseManifest,
  reserve,
  skipRange,
  autoSkipMarker,
  captionPreferences,
  parseSeasonManifest,
  mergeSources,
  availableEpisodes,
  libraryStatuses,
  libraryItems,
  recommend,
  russianLayout,
  parseProviderCatalogue,
  dayKey,
  watchedDelta,
  addWatch,
  seasonRelations,
  rememberLink,
  sourceTitleIds,
  sourcesForEpisode,
  verifiedAlternatives,
  episodesForIds,
  replaceProviderFeed,
  reconnectDelay,
  dashNetworkStatus,
  episodeRecord,
  episodePosition,
  writeEpisode,
  relationGroups,
  traceSeasonChain,
  defaultHotkeys,
  normalizeHotkeys,
  changeHotkey,
  hlsBufferProfile,
  nextPlayableEpisode,
  previewKind,
  appearancePrefs,
  resumeCards,
  titleMatches,
  calendarItems,
  trackedSeason,
  activitySummary,
  smartLibrary,
  filteredHistory,
  completedTitle,
  hlsPreviewURL,
  avatarPresets,
  personalAppearance,
  stablePlaybackSample,
  seekBy,
  formatMediaTime,
  bufferedAhead,
  nextPrefs,
  variantFor,
  hlsCapIndex,
  lowerHeightIndex,
  switchPosition,
  profileAchievements,
  countdownLabel,
  personalGif,
  studioNames,
} from "./media-tools.mjs";
import { setupDiscovery } from "./discovery.mjs";
import { setupCinema } from "./cinema.mjs";
import { setupSearch } from "./search.mjs";
import { setupProfiles } from "./profiles.mjs";
import { setupDownloads, detectEpisodes } from "./downloads.mjs";
import { setupSystem } from "./system.mjs";
import { setupAlerts } from "./alerts.mjs";
import { liveHost } from "./invite.mjs";
import { directHost, pairTools } from "./pair.mjs";
import { setupConnect } from "./connect.mjs";
export function mountController() {
  "use strict";
  const $ = (id) => document.getElementById(id);
  // A backdrop click dismisses a modal, never a click on its content or a drag.
  for (const dialog of document.querySelectorAll("dialog")) {
    let gesture = null,
      ready = false;
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.target === dialog &&
        (e.clientX < r.left ||
          e.clientX >= r.right ||
          e.clientY < r.top ||
          e.clientY >= r.bottom)
      );
    };
    const reset = () => {
      gesture = null;
      ready = false;
    };
    dialog.addEventListener("pointerdown", (e) => {
      reset();
      if (dialog.open && e.isPrimary && e.button === 0 && outside(e))
        gesture = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    dialog.addEventListener("pointermove", (e) => {
      if (
        gesture &&
        e.pointerId === gesture.id &&
        (!outside(e) ||
          Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 10)
      )
        reset();
    });
    dialog.addEventListener("pointerup", (e) => {
      ready =
        !!gesture &&
        e.pointerId === gesture.id &&
        e.button === 0 &&
        outside(e) &&
        Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) <= 10;
      gesture = null;
    });
    dialog.addEventListener("pointercancel", reset);
    dialog.addEventListener("close", reset);
    dialog.addEventListener("click", (e) => {
      const dismiss =
        ready && dialog.open && e.button === 0 && e.detail > 0 && outside(e);
      reset();
      if (dismiss) {
        e.preventDefault();
        e.stopPropagation();
        dialog.close();
      }
    });
  }

  const extensions = [];
  function emit(name, ...args) {
    for (const ext of extensions) ext?.[name]?.(...args);
  }
  function openYummy(alias) {
    if (window.anikai?.openYummy) {
      window.anikai
        .openYummy(typeof alias === "string" ? alias : undefined)
        .catch(() =>
          alert("Не удалось открыть YummyAnime. Проверьте подключение."),
        );
    } else {
      window.open(
        "https://ru.yummy-ani.me/catalog",
        "_blank",
        "noopener,noreferrer",
      );
    }
  }
  $("yummyDetail").onclick = () =>
    openYummy(current?.provider === "yummy" ? current.alias : undefined);
  $("yummyOpen").onclick = () => openYummy();
  $("quitApp").onclick = () => {
    saveProgress(true);
    if (window.anikai?.quit) window.anikai.quit();
    else {
      if (!window.close())
        setStatus("catalogStatus", "Закройте вкладку для выхода.");
    }
  };
  const BASE = "https://shikimori.io";
  const LIMIT = 18;
  const seed = offlineTitles;
  const builtIn = new Map(seed.map((a) => [a.id, a]));
  const featuredDescriptions = new Map([
    [
      32281,
      "Мицуха живёт в горном городке, Таки — в Токио. Однажды они просыпаются в телах друг друга и начинают оставлять записки.",
    ],
    [
      40748,
      "Юдзи проглатывает проклятый предмет, чтобы спасти друзей, и попадает в мир магов, где каждое проклятие имеет свою цену.",
    ],
    [
      16498,
      "Сто лет человечество укрывалось за тремя стенами. Когда первая стена рушится, Эрен решает узнать, что ждёт его за её пределами.",
    ],
    [
      1535,
      "Школьник Лайт находит тетрадь, способную убить любого, чьё имя в неё впишут. Его след берёт загадочный детектив L.",
    ],
    [
      5114,
      "Братья Элрики ищут философский камень, чтобы вернуть себе тела, утраченные во время запретного алхимического ритуала.",
    ],
  ]);
  let restoring = false,
    feedCommitPending = false,
    feedSettingsDirty = false;
  const failedWrites = new Set();
  const blocked = !!window.anikai?.load && !window.__anikaiData;
  function storageMessage() {
    const node = $("saveWarning");
    node.hidden = !blocked && !failedWrites.size;
    node.textContent = blocked
      ? "Не удалось прочитать медиатеку. Сохранение отключено. Перезапустите ANIKAI."
      : failedWrites.size
        ? "Изменения не сохранены. Проверьте свободное место и экспортируйте данные перед выходом."
        : "";
  }
  storageMessage();
  function get(key, fallback) {
    try {
      const data = window.__anikaiData;
      // A missing SQLite row can mean a recovery point restored an empty section.
      const value = window.anikai?.load
        ? data?.[key]
        : JSON.parse(localStorage.getItem("anikai." + key));
      return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : fallback;
    } catch {
      return fallback;
    }
  }
  function storedSources(val) {
    if (!Object.hasOwn(val, "demo:1")) return val;
    const { "demo:1": demo, ...userSources } = val;
    return userSources;
  }
  async function put(key, val, progressRow) {
    if (restoring || blocked) return;
    if (key === "sources") val = storedSources(val);
    if (key === "settings" && feedCommitPending) {
      feedSettingsDirty = true;
      return;
    }
    try {
      if (key === "history" && progressRow && window.anikai?.saveProgress &&
          !failedWrites.has(key))
        await window.anikai.saveProgress(progressRow);
      else if (window.anikai?.store) await window.anikai.store(key, val);
      else localStorage.setItem("anikai." + key, JSON.stringify(val));
      if (failedWrites.delete(key)) storageMessage();
    } catch {
      failedWrites.add(key);
      storageMessage();
    }
  }
  let favorites = get("favorites", {}),
    history = get("history", {}),
    sources = get("sources", {});
  let library = get("library", {}),
    settings = get("settings", {
      theme: "dark",
      preferredDub: "",
      preferredQuality: "0",
      autoNext: false,
      autoPlay: false,
    });
  if (Object.hasOwn(settings, "kodikLinks")) {
    delete settings.kodikLinks;
    put("settings", settings);
  }
  let featuredIndex = 0,
    featuredList = [];
  for (const k of [
    "watchStats",
    "collections",
    "titlePrefs",
    "confirmedLinks",
    "providerFeeds",
  ])
    if (
      !settings[k] ||
      typeof settings[k] !== "object" ||
      Array.isArray(settings[k])
    )
      settings[k] = {};
  let view = "catalog",
    page = 1,
    current = null,
    episode = 1,
    hls = null,
    dash = null,
    request = 0,
    controller = null,
    hasMore = false,
    selectedSource = null,
    backView = "catalog",
    backScroll = 0,
    backFocus = null,
    backSearch = "",
    catalogPending = false,
    lastSave = 0,
    sessionKey = "",
    lastQuery = "",
    catalogMode = "local";
  const video = $("video");
  const kindNames = {
    tv: "Сериал",
    movie: "Фильм",
    ova: "OVA",
    ona: "ONA",
    special: "Спецвыпуск",
    tv_special: "Спецвыпуск",
    music: "Клип",
  };
  const statusNames = {
    ongoing: "Онгоинг",
    released: "Завершён",
    anons: "Анонс",
  };
  function title(a) {
    return a.russian || a.name || "Без названия";
  }
  function el(tag, cls, txt) {
    let e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
  function urlFor(x) {
    try {
      let u = new URL(x, BASE);
      return !u.username &&
        !u.password &&
        ["https:", "http:"].includes(u.protocol)
        ? u.href
        : "";
    } catch {
      return "";
    }
  }
  function cover(a) {
    if (
      builtIn.has(a.id) &&
      (a.local || (!a.image?.original && !a.poster?.originalUrl))
    )
      return "./art/" + a.id + ".jpg";
    return a.image?.original
      ? urlFor(a.image.original)
      : a.poster?.originalUrl
        ? urlFor(a.poster.originalUrl)
        : "";
  }
  function info(a) {
    return [
      String(a.aired_on || "").slice(0, 4),
      kindNames[a.kind] || a.kind,
      a.kind === "movie"
        ? a.duration
          ? a.duration + " мин."
          : null
        : a.episodes
          ? a.episodes + " сер."
          : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function key() {
    return current.id + ":" + episode;
  }
  function setStatus(id, msg, warn = false) {
    $(id).textContent = msg;
    $(id).classList.toggle("warn", warn);
  }
  function option(select, val, label) {
    let o = el("option", "", label);
    o.value = val;
    select.append(o);
  }
  function toggleFav(a) {
    if (favorites[a.id]) delete favorites[a.id];
    else favorites[a.id] = a;
    put("favorites", favorites);
    emit("favorite", a);
    if (view === "favorites" || view === "recommendations") loadCatalog();
    else if (view === "detail") renderDetailTop();
    else if (view === "library" && $("smartCollection").value === "favorite")
      loadCatalog();
    else {
      for (const button of $("cards").querySelectorAll(".fav")) {
        if (button.dataset.id === String(a.id)) paintFavorite(button, a);
      }
      if (featuredList[featuredIndex]?.id === a.id)
        paintFavorite($("featuredFav"), a);
    }
  }
  function paintFavorite(button, a) {
    const on = !!favorites[a.id];
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
    button.title = on ? "Убрать из избранного" : "В избранное";
    button.setAttribute("aria-label", button.title + " · " + title(a));
  }
  function updateLayoutHint() {
    let fix = russianLayout($("search").value);
    $("layoutHint").hidden = !fix;
    $("layoutFix").textContent = fix
      ? "Искать «" + fix + "» (русская раскладка)"
      : "";
  }
  $("search").addEventListener("input", updateLayoutHint);
  $("search").addEventListener("search", () => {
    if (view !== "detail" && !$("search").value && lastQuery)
      $("searchForm").requestSubmit();
  });
  document.addEventListener("keydown", (event) => {
    if (document.querySelector("dialog[open]")) return;
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
      event.preventDefault();
      $("search").focus();
      $("search").select();
    } else if (event.key === "Escape" && !$("moreLinks").hidden) {
      setNavMenu(false);
      $("navMore").focus();
    }
  });
  function setNavMenu(open) {
    $("moreLinks").hidden = !open;
    $("navMore").setAttribute("aria-expanded", String(open));
  }
  $("navMore").onclick = () => setNavMenu($("moreLinks").hidden);
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#navMore")) setNavMenu(false);
  });
  document.addEventListener("focusin", (event) => {
    if (!event.target.closest(".nav-expand")) setNavMenu(false);
  });
  for (const btn of document.querySelectorAll("[data-jump]")) {
    btn.onclick = () => $(btn.dataset.jump).scrollIntoView({ block: "start" });
  }
  for (const btn of document.querySelectorAll(".demo-tests button")) {
    btn.addEventListener("click", () => $("settings").close());
  }
  $("layoutFix").onclick = () => {
    let fix = russianLayout($("search").value);
    if (!fix) return;
    $("search").value = fix;
    updateLayoutHint();
    $("searchForm").requestSubmit();
  };
  let lastCards = [],
    unfilteredCards = [],
    candidatePool = new Map(),
    remoteEpisodes = [],
    detailRequest = 0,
    playbackGeneration = 0;
  const diagnosticsLog = [];
  let playbackEvidence = {};
  let episodeCheck = null,
    networkCheck = null,
    runtimeCheck = null;
  let sourceCheckRun = 0,
    sourceCheckBusy = false,
    sourceCheckOffset = 0;
  let triedSources = new Set(),
    switchScheduled = false;
  let autoSkippedSegments = new Set();
  let pendingMetadata = null,
    playIntent = false,
    lastPosition = 0,
    selectedHeight = 0,
    mediaRecovery = 0,
    detailFailed = false;
  let reconnectAttempt = 0,
    reconnectTimer = null,
    stallTimer = null,
    reconnectPosition = 0,
    stableSample = null;
  function report(kind, code) {
    diagnosticsLog.push({
      time: new Date().toISOString(),
      kind,
      code: String(code)
        .replace(/[^a-zA-Z0-9_ .:-]/g, "")
        .slice(0, 100),
    });
    if (diagnosticsLog.length > 50) diagnosticsLog.shift();
  }
  function lowerStreamIndex() {
    if (selectedSource?.variants?.length) return -1;
    try {
      const levels =
        hls?.levels || dash?.getRepresentationsByType("video") || [];
      return lowerHeightIndex(levels, video.videoHeight || recoveryHeight());
    } catch {
      return -1;
    }
  }
  function updateRecovery() {
    $("retryVideo").disabled = !selectedSource && !detailFailed;
    $("lowerQuality").disabled =
      !(selectedSource?.variants || []).some(
        (v) => v.height < selectedHeight,
      ) && lowerStreamIndex() < 0;
  }
  function resumePosition() {
    return !pendingMetadata &&
      video.readyState >= 1 &&
      Number.isFinite(video.currentTime)
      ? video.currentTime
      : lastPosition;
  }
  function clearStall() {
    if (stallTimer !== null) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  }
  function clearReconnect() {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    clearStall();
  }
  function isRemoteStream() {
    const s = selectedSource;
    if (!s || current?.demo) return false;
    return (
      /^https?:\/\//i.test(s.url || "") ||
      s.variants?.some((v) => /^https?:\/\//i.test(v.url || ""))
    );
  }
  function recoveryHeight() {
    if (selectedSource?.variants?.length)
      return $("quality").value === "-1" ? 0 : selectedHeight;
    let index = Number($("quality").value);
    if (index < 0) return 0;
    try {
      return (
        hls?.levels?.[index]?.height ||
        dash?.getRepresentationsByType("video")?.[index]?.height ||
        0
      );
    } catch {
      return 0;
    }
  }
  function scheduleReconnect(reason, status) {
    const delay = reconnectDelay({
      reason,
      status,
      attempt: reconnectTimer !== null ? 0 : reconnectAttempt,
      enabled: settings.autoReconnect !== false,
      remote: isRemoteStream(),
      playing: playIntent || !video.paused,
    });
    if (reconnectTimer !== null && delay !== null) return true;
    if (delay === null) return false;
    clearStall();
    stableSample = null;
    const source = selectedSource,
      generation = playbackGeneration,
      height = recoveryHeight();
    reconnectPosition = resumePosition();
    reconnectAttempt++;
    report("playback", "reconnect-scheduled");
    setStatus(
      "playerStatus",
      "Сетевой сбой. Повторное подключение через 2 секунды…",
      true,
    );
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (
        generation !== playbackGeneration ||
        source !== selectedSource ||
        view !== "detail" ||
        settings.autoReconnect === false ||
        (!playIntent && video.paused)
      )
        return;
      report("playback", "reconnect-attempt");
      startSource(source, height, reconnectPosition, true, reconnectAttempt);
    }, delay);
    return true;
  }
  function watchStall() {
    if (
      stallTimer !== null ||
      reconnectTimer !== null ||
      !isRemoteStream() ||
      settings.autoReconnect === false ||
      !(playIntent || !video.paused) ||
      video.seeking ||
      video.ended
    )
      return;
    const generation = playbackGeneration,
      position = video.currentTime;
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (
        generation !== playbackGeneration ||
        view !== "detail" ||
        (video.paused && !playIntent) ||
        video.ended ||
        video.seeking ||
        Math.abs(video.currentTime - position) > 0.25
      )
        return;
      if (!scheduleReconnect("stall"))
        failPlayback(
          "stall-timeout",
          "Видео не продвигается. Повторите подключение или выберите другой источник.",
        );
    }, 20000);
  }
  function failPlayback(code, message) {
    clearReconnect();
    report("playback", code);
    setStatus("playerStatus", message, true);
    updateRecovery();
    if (!settings.autoReserve || !selectedSource || switchScheduled) return;
    triedSources.add(selectedSource.id);
    let previous = selectedSource,
      next = reserve(activeSources(), previous, triedSources);
    if (!next) return;
    switchScheduled = true;
    let gen = playbackGeneration,
      position =
        previous.timeline && previous.timeline === next.timeline
          ? resumePosition()
          : 0,
      play = playIntent || !video.paused;
    queueMicrotask(() => {
      switchScheduled = false;
      if (gen !== playbackGeneration || selectedSource !== previous) return;
      report("playback", "reserve-selected");
      $("dub").value = next.id;
      startSource(next, 0, position, play);
      setStatus(
        "playerStatus",
        "Резерв: " +
          next.name +
          (position
            ? " · позиция сохранена"
            : " · с начала (таймлайн не подтверждён)"),
      );
    });
  }
  $("reloadCatalog").onclick = () => loadCatalog();
  $("clearCatalogCache").onclick = async () => {
    try {
      if (!window.anikai?.clearCatalogCache)
        throw Error("Требуется desktop-сборка");
      await window.anikai.clearCatalogCache();
      $("diagnosticsResult").textContent =
        "Кэш каталога очищен. Медиатека сохранена.";
    } catch (e) {
      $("diagnosticsResult").textContent = e.message;
    }
  };
  function diagnosticSnapshot() {
    let hlsSupported = false,
      dashSupported = false;
    try {
      hlsSupported =
        typeof window.Hls === "function" && window.Hls.isSupported();
      dashSupported = !!window.dashjs?.MediaPlayer && !!window.MediaSource;
    } catch {}
    return diagnosticReport({
      runtime: runtimeCheck,
      network: networkCheck,
      episodes: episodeCheck,
      provider: current?.demo
        ? "test"
        : current?.provider === "libria"
          ? "libria"
          : current
            ? "local"
            : $("provider").value,
      player: {
        readyState: video.readyState,
        networkState: video.networkState,
        mediaError: video.error?.code,
        width: video.videoWidth,
        height: video.videoHeight,
        position: video.currentTime,
        hls: hlsSupported,
        dash: dashSupported,
        fullscreen: !!document.fullscreenElement,
        audioDecoded: playbackEvidence.audioDecoded === true ? true : null,
      },
      evidence: playbackEvidence,
      events: diagnosticsLog,
    });
  }
  async function checkRuntime() {
    if (!window.anikai?.runtimeDiagnostics) return null;
    try {
      runtimeCheck = await window.anikai.runtimeDiagnostics();
      return runtimeCheck;
    } catch {
      runtimeCheck = null;
      return null;
    }
  }
  $("checkRuntime").onclick = async () => {
    const b = $("checkRuntime");
    b.disabled = true;
    try {
      await checkRuntime();
      const r = diagnosticSnapshot();
      $("diagnosticsResult").textContent = [
        "ANIKAI " + appVersion,
        "SQLite: " +
          (r.runtime.sqlite === "ok"
            ? "проверка целостности пройдена"
            : r.runtime.sqlite === "failed"
              ? "ошибка проверки"
              : "не проверено"),
        "Аппаратное декодирование (статус Chromium): " +
          (r.runtime.gpuVideo || "не проверено"),
        "HLS.js: " + (r.player.hls ? "доступна" : "не доступна"),
        "dash.js: " +
          (r.player.dash ? "загружена" : "не загружена (откройте тест DASH)"),
        "Видео: " +
          (r.evidence.progress
            ? "наблюдалось воспроизведение"
            : "не подтверждено"),
        "Аудиодекодирование: " +
          (r.player.audioDecoded ? "наблюдалось" : "не подтверждено"),
        "Фактический звук и онлайн-поток проверяются отдельно.",
      ].join("\n");
    } finally {
      b.disabled = false;
    }
  };
  $("saveReport").onclick = async () => {
    const b = $("saveReport");
    b.disabled = true;
    try {
      await checkRuntime();
      let data = diagnosticSnapshot(),
        u = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
      let a = el("a");
      a.href = u;
      a.download = "anikai-diagnostics.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    } finally {
      b.disabled = false;
    }
  };
  $("retryVideo").onclick = () => {
    triedSources.clear();
    if (detailFailed && !selectedSource) {
      openAnime(current);
      return;
    }
    if (!selectedSource) return;
    let source = selectedSource,
      t = resumePosition(),
      play = playIntent || !video.paused;
    report("playback", "manual-retry");
    startSource(source, recoveryHeight(), t, play);
  };
  $("lowerQuality").onclick = () => {
    let source = selectedSource,
      v = source?.variants
        ?.filter((v) => v.height < selectedHeight)
        .sort((a, b) => b.height - a.height)[0];
    if (!v) {
      const i = lowerStreamIndex();
      if (i >= 0 && $("quality").querySelector('option[value="' + i + '"]')) {
        $("quality").value = String(i);
        $("quality").onchange();
      }
      return;
    }
    let t = resumePosition(),
      play = playIntent || !video.paused;
    report("playback", "lower-quality");
    startSource(source, v.height, t, play);
  };

  function ids() {
    return sourceTitleIds(current, settings.confirmedLinks || {});
  }
  function episodeList() {
    return episodesForIds(remoteEpisodes, sources, ids());
  }
  function activeSources() {
    return sourcesForEpisode(
      sources,
      ids(),
      episode,
      remoteEpisodes.find((e) => e.ordinal === episode)?.sources || [],
    );
  }
  function renderProviderOverview() {
    const box = $("providerOverviewRows"),
      status = $("providerOverview");
    if (!box || !status || !current) return;
    box.replaceChildren();
    let list = activeSources(),
      groups = new Map();
    for (const source of list) {
      let name =
          source.edition || source.studio || source.name || "Без названия",
        provider =
          source.provider ||
          (source.url?.startsWith("anikai-media:")
            ? "Локальный файл"
            : "Ручной источник");
      let key = JSON.stringify([provider, name]);
      groups.set(key, {
        provider,
        name,
        count: (groups.get(key)?.count || 0) + 1,
      });
    }
    status.textContent =
      "Серия " +
      episode +
      " · источников: " +
      list.length +
      " · подключённых каталогов: " +
      Object.keys(settings.providerFeeds || {}).length;
    if (!groups.size)
      box.append(
        el("p", "sub", "Для этой серии пока нет подключённых видеопотоков."),
      );
    for (const { provider, name, count } of groups.values())
      box.append(el("div", "sub", provider + " · " + name + " · " + count));
  }
  function pref() {
    return current && !current.demo
      ? settings.titlePrefs[String(current.id)] || {}
      : {};
  }
  function rememberPref(k, v) {
    if (!current || current.demo) return;
    let id = String(current.id);
    if (!/^(?:[1-9]\d{0,8}|libria-[1-9]\d{0,8}|yummy-[a-zA-Z0-9_-]+)$/.test(id))
      return;
    settings.titlePrefs[id] = { ...pref(), [k]: v };
    put("settings", settings);
  }
  function preferredHeight() {
    return Number(pref().quality ?? settings.preferredQuality) || 0;
  }
  function preferredStudio() {
    return pref().studio || settings.preferredDub || "";
  }
  function applyTitlePrefs() {
    const p = pref();
    $("speed").value = [
      "0.25",
      "0.5",
      "0.75",
      "1",
      "1.25",
      "1.5",
      "1.75",
      "2",
    ].includes(String(p.speed))
      ? String(p.speed)
      : "1";
    video.playbackRate = Number($("speed").value);
    const captions = captionPreferences(
      {
        size: p.captionSize,
        color: p.captionColor,
        background: p.captionBackground,
      },
      {
        size: settings.captionSize,
        color: settings.captionColor,
        background: settings.captionBackground,
      },
    );
    for (const [id, key] of [
      ["captionSize", "size"],
      ["captionColor", "color"],
      ["captionBackground", "background"],
    ]) {
      $(id).value = captions[key];
      video.dataset[id] = captions[key];
    }
  }

  function syncProvider() {
    let lib = $("provider").value === "libria";
    $("sort").querySelector("[value=ranked]").disabled = lib;
    $("sort").querySelector("[value=name]").disabled = lib;
    $("state").querySelector("[value=anons]").disabled = lib;
    if (lib && ["ranked", "name"].includes($("sort").value))
      $("sort").value = "popularity";
    if (lib && $("state").value === "anons") $("state").value = "";
    document.querySelector('[data-release-state="anons"]').disabled = lib;
  }
  $("provider").onchange = () => {
    syncProvider();
    page = 1;
    loadCatalog();
  };
  $("libriaOpen").onclick = () => {
    $("provider").value = "libria";
    syncProvider();
    changeView("catalog");
  };
  $("findLibria").onclick = () => {
    let q = title(current);
    clearGenres();
    $("provider").value = "libria";
    syncProvider();
    changeView("catalog", q);
  };
  $("diagnostics").onclick = async () => {
    let b = $("diagnostics");
    b.disabled = true;
    $("diagnosticsResult").textContent = "Проверка…";
    try {
      if (!window.anikai?.diagnostics) throw Error("Доступно в desktop-сборке");
      let r = await window.anikai.diagnostics();
      networkCheck = r;
      $("diagnosticsResult").textContent = r
        .map((x) => {
          report("api", x.name + " " + (x.code || (x.ok ? "OK" : "failed")));
          return (
            x.name +
            ": " +
            (x.ok ? "API отвечает" : x.error) +
            (Number.isFinite(x.ms) ? " · " + x.ms + " мс" : "")
          );
        })
        .join("\n");
    } catch (e) {
      $("diagnosticsResult").textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  $("checkEpisodes").onclick = async () => {
    let b = $("checkEpisodes");
    b.disabled = true;
    $("diagnosticsResult").textContent =
      "Проверяем каталог и до трёх релизов AniLiberty…";
    try {
      if (!window.anikai?.probeEpisodes)
        throw Error("Доступно в desktop-сборке");
      let r = await window.anikai.probeEpisodes();
      episodeCheck = r;
      report("api", "episodes " + r.code);
      $("diagnosticsResult").textContent = r.ok
        ? "AniLiberty: API вернул " +
          r.episodes +
          " сер. с видеоссылками · " +
          r.qualities.map((q) => q + "p").join(", ") +
          "\nДоступность самих видеопотоков ещё не проверена. Откройте «Смотреть онлайн» и запустите серию."
        : "AniLiberty: " +
          r.code +
          " · этап: " +
          (r.stage === "catalog" ? "каталог" : "серии") +
          " · проверено релизов: " +
          r.examined;
    } catch (e) {
      $("diagnosticsResult").textContent = "Проверка серий недоступна.";
      report("api", "episode-check-failed");
    } finally {
      b.disabled = false;
    }
  };
  function renderCards(list, { initial = false } = {}) {
    list = list.filter(
      (a) => a && a.id != null && typeof (a.russian || a.name) === "string",
    );
    if (view === "catalog") {
      if ($("state").value === "released") list = list.filter(completedTitle);
      // List endpoints often omit studios and duration, unlike the title endpoint.
      list = list.map((a) => {
        const extra = builtIn.get(a.id);
        if (!extra || a.local) return a;
        return {
          ...a,
          studios: studioNames(a).length ? a.studios : extra.studios,
          duration: a.duration || extra.duration,
          genres: a.genres?.length ? a.genres : extra.genres,
        };
      });
    }
    unfilteredCards = list;
    const studio = $("studioPage");
    const old = studio.value || studio.dataset.pending || "";
    if (initial) studio.dataset.pending = old;
    else delete studio.dataset.pending;
    studio.replaceChildren();
    option(studio, "", "Все студии");
    const studios =
      view === "catalog"
        ? [...new Set(list.flatMap(studioNames))].sort((a, b) =>
            a.localeCompare(b),
          )
        : [];
    for (const name of studios) option(studio, name, name);
    studio.value = studios.includes(old) ? old : "";
    studio.disabled = !studios.length;
    if (view === "catalog" && studio.value)
      list = list.filter((a) => studioNames(a).includes(studio.value));
    for (const ext of extensions) if (ext?.filter) list = ext.filter(list);
    lastCards = list;
    $("resultCount").textContent = String(list.length);
    $("resultCount").title = "Тайтлов на странице: " + list.length;
    $("randomAnime").disabled = !list.length;
    renderFeatured(list);
    if (view === "catalog") {
      for (const a of list)
        if (a && a.id != null) {
          candidatePool.set(String(a.id), a);
          if (candidatePool.size > 600)
            candidatePool.delete(candidatePool.keys().next().value);
        }
    }
    emit("cards", list);
    $("cards").replaceChildren();
    if (!list.length) {
      const empty = el("div", "empty");
      const messages = {
        favorites: "В избранном пока пусто. Нажмите на сердце на постере.",
        history: "Здесь появятся просмотренные серии.",
        continue: "Нет незаконченных серий.",
        library: "Здесь появятся тайтлы, которым вы назначите статус.",
      };
      const filtered =
        $("search").value.trim() ||
        (view === "library" && Object.keys(library).length) ||
        (view === "history" && Object.keys(history).length);
      empty.append(
        el(
          "strong",
          "",
          (!filtered && messages[view]) ||
            "По этим условиям ничего не найдено.",
        ),
      );
      const action = el(
        "button",
        "",
        view === "catalog" ? "Сбросить фильтры" : "В каталог",
      );
      action.onclick = () =>
        view === "catalog" ? $("resetFilters").click() : changeView("catalog");
      empty.append(action);
      $("cards").append(empty);
      return;
    }
    const batchSize = nextPrefs(settings).lowPower ? 24 : 60;
    let rendered = 0;
    const more = el("button", "catalog-more", "");
    more.type = "button";
    function appendBatch() {
      more.remove();
      const fragment = document.createDocumentFragment();
      list.slice(rendered, rendered + batchSize).forEach((a) => {
        let tile = el("article", "tile"),
          p = el("button", "poster");
        p.type = "button";
        p.style.setProperty(
          "--tone",
          ["#563865", "#23566a", "#57456f", "#5b3e50", "#31544f"][
            (Number(a.id) || a.providerId || 0) % 5
          ] || "#383257",
        );
        p.setAttribute("aria-label", "Открыть " + title(a));
        p.append(el("span", "placeholder", title(a)));
        let u = cover(a);
        if (u) {
          let img = el("img");
          img.src = u;
          img.alt = title(a);
          img.loading = "lazy";
          img.decoding = "async";
          img.onerror = () => {
            if (
              builtIn.has(a.id) &&
              img.getAttribute("src") !== "./art/" + a.id + ".jpg"
            )
              img.src = "./art/" + a.id + ".jpg";
            else img.remove();
          };
          p.append(img);
        }
        if (Number(a.score) > 0) {
          const rating = el("span", "rating");
          rating.append(
            $("heroScore").querySelector("svg").cloneNode(true),
            Number(a.score).toFixed(1),
          );
          p.append(rating);
        }
        p.onclick = () => openAnime(a);
        let f = el("button", "fav");
        f.dataset.id = String(a.id);
        f.append($("featuredFav").querySelector("svg").cloneNode(true));
        paintFavorite(f, a);
        f.onclick = () => toggleFav(a);
        let h = el("h3", "", title(a));
        h.onclick = () => openAnime(a);
        let meta = el("div", "sub", info(a));
        tile.append(p, f, h, meta);
        if (view === "recommendations" && a.recommendationReason)
          tile.append(el("div", "recommend-reason", a.recommendationReason));
        if (view === "library") {
          const x = library[a.id],
            progress = history[a.id];
          tile.append(el("div", "library-chip", x?.status || ""));
          if (x?.rating)
            tile.append(el("div", "sub", "Ваша оценка: " + x.rating + "/10"));
          if (progress?.episode)
            tile.append(
              el("div", "sub", "Последняя серия: " + progress.episode),
            );
        }
        if (view === "continue" && history[a.id]?.episode)
          tile.append(
            el(
              "div",
              "library-chip",
              "Серия " +
                history[a.id].episode +
                " · " +
                Math.floor((history[a.id].time || 0) / 60) +
                " мин.",
            ),
          );
        if (view === "history" || view === "continue") {
          let del = el("button", "history-remove", "Удалить из истории");
          del.type = "button";
          del.onclick = () => {
            if (
              !confirm(
                "Удалить «" +
                  title(a) +
                  "» из истории вместе с таймкодами и отметками серий? Избранное и медиатека сохранятся.",
              )
            )
              return;
            for (const id of progressIds(a)) delete history[id];
            put("history", history);
            loadCatalog();
          };
          tile.append(del);
        }
        fragment.append(tile);
      });
      rendered = Math.min(list.length, rendered + batchSize);
      $("cards").append(fragment);
      if (rendered < list.length) {
        more.textContent =
          "Показать ещё " +
          Math.min(batchSize, list.length - rendered) +
          " · " +
          rendered +
          " из " +
          list.length;
        $("cards").append(more);
      }
    }
    more.onclick = () => appendBatch();
    appendBatch();
  }
  const includedGenres = new Set(),
    excludedGenres = new Set();
  function clearGenres() {
    includedGenres.clear();
    excludedGenres.clear();
    $("genre").value = "";
    $("genreMode").value = "include";
  }
  function syncGenres() {
    $("genre").value = includedGenres.size === 1 ? [...includedGenres][0] : "";
  }
  function localList(q) {
    return filterOffline(seed, {
      query: q,
      kind: $("kind").value,
      status: $("state").value,
      year: $("year").value,
      order: $("sort").value,
      include: [...includedGenres],
      exclude: [...excludedGenres],
    });
  }
  function setCategories(show) {
    $("categoriesPanel").hidden = !show;
    $("categoriesOpen").setAttribute("aria-expanded", String(show));
  }
  function loadCatalog() {
    if (view === "catalog" && !$("year").checkValidity()) {
      $("year").reportValidity();
      return;
    }
    const job = loadPage(),
      id = request;
    catalogPending = true;
    return job.finally(() => {
      if (id === request) catalogPending = false;
    });
  }
  async function loadPage() {
    for (const b of document.querySelectorAll("[data-release-state]")) {
      const active = b.dataset.releaseState === $("state").value;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    }
    let n = ++request;
    if (controller) controller.abort();
    controller = new AbortController();
    let q = $("search").value.trim();
    lastQuery = q;
    updateLayoutHint();
    $("heading").textContent =
      view === "favorites"
        ? "Избранное"
        : view === "history"
          ? "История просмотров"
          : view === "library"
            ? "Моя медиатека"
            : view === "recommendations"
              ? "Рекомендации"
              : view === "continue"
                ? "Продолжить просмотр"
                : q
                  ? "Результаты поиска"
                  : "Каталог аниме";
    let genre = includedGenres.size || excludedGenres.size;
    let genreLabel = [
      includedGenres.size ? "Включено: " + includedGenres.size : "",
      excludedGenres.size ? "Исключено: " + excludedGenres.size : "",
    ]
      .filter(Boolean)
      .join(" · ");
    $("genreSummary").textContent = genreLabel || "Все жанры";

    if (view !== "catalog") setCategories(false);
    $("categoriesOpen").classList.toggle("has-filters", !!genre);
    const totalGenres = includedGenres.size + excludedGenres.size;
    $("categoriesOpen").querySelector("span").textContent = totalGenres
      ? "Категории · " + totalGenres
      : "Категории";
    document.querySelectorAll("[data-genre]").forEach((b) => {
      let k = b.dataset.genre,
        active = k ? includedGenres.has(k) : !genre,
        excluded = excludedGenres.has(k);
      b.classList.toggle("active", active);
      b.classList.toggle("excluded", excluded);
      b.setAttribute("aria-pressed", String(active || excluded));
      b.title = excluded ? "Исключён" : active ? "Включён" : "Не выбран";
    });
    updateHomeVisibility();
    $("filters").hidden = view !== "catalog";
    $("pager").hidden = view !== "catalog";
    $("libraryFilters").hidden = view !== "library";
    $("historyFilters").hidden = view !== "history" && view !== "continue";
    if (view === "recommendations") {
      setStatus(
        "catalogStatus",
        "Подборка по избранному, оценкам и жанрам из доступного каталога…",
      );
      let candidates = [...candidatePool.values(), ...seed];
      let note = " · локальная подборка";
      try {
        if (window.anikai?.catalogSnapshot) {
          let r = await window.anikai.catalogSnapshot("all", {
            page: "1",
            limit: "36",
            order: "ranked",
            censored: "true",
          });
          if (Array.isArray(r.list) && r.list.length) {
            candidates = [...r.list, ...candidates];
            note = r.cached?.length
              ? " · включая сохранённый каталог"
              : " · включая онлайн-каталог";
            if (r.errors?.length) note += " · часть источников недоступна";
          }
        }
      } catch {}
      if (n !== request || view !== "recommendations") return;
      let list = recommend(
        candidates.filter((a) => titleMatches(a, q)),
        { favorites, library, history, links: settings.confirmedLinks },
      );
      renderCards(list);
      setStatus(
        "catalogStatus",
        list.length + " рекомендаций" + note + " · наличие видео не проверено",
      );
      return;
    }
    if (view !== "catalog") {
      let list =
        view === "favorites"
          ? Object.values(favorites)
          : view === "library"
            ? smartLibrary(
                libraryItems(
                  library,
                  history,
                  $("libraryFilter").value,
                  $("librarySort").value,
                ),
                history,
                $("smartCollection").value,
                favorites,
                settings.confirmedLinks,
              ).map((x) => x.anime)
            : filteredHistory(
                history,
                view === "continue" ? "unfinished" : $("historyProgress").value,
                $("historyPeriod").value,
              ).map((x) => x.anime);
      list = list.filter((a) => a && titleMatches(a, q));
      renderCards(list);
      setStatus("catalogStatus", list.length + " тайтлов");
      return;
    }
    $("pageLabel").textContent = "Страница " + page;
    $("prev").disabled = page === 1;
    $("next").disabled = true;
    setStatus("catalogStatus", "Загрузка каталога…");
    let lib = $("provider").value === "libria",
      all =
        $("provider").value === "all" &&
        !!(window.anikai?.multiCatalog || window.anikai?.catalogSnapshot);
    const localFirst = page === 1 && !lib;
    const checkCacheFirst = localFirst && n === 1 &&
      window.anikai?.peekCatalog && window.anikai?.catalogSnapshot;
    if (localFirst) {
      if (!checkCacheFirst) renderCards(localList(q), { initial: true });
    } else {
      $("cards").replaceChildren(el("div", "loading", "Загружаем тайтлы…"));
      $("randomAnime").disabled = true;
      $("resultCount").textContent = "…";
    }
    let params = new URLSearchParams({
      page: String(page),
      limit: String(LIMIT),
      order: $("sort").value,
      censored: "true",
    });
    if (q) params.set("search", q);
    if ($("kind").value) params.set("kind", $("kind").value);
    if ($("state").value) params.set("status", $("state").value);
    if ($("year").value) params.set("season", $("year").value);
    if (includedGenres.size === 1)
      params.set("genreKey", [...includedGenres][0]);
    else if (includedGenres.size)
      params.set("genreKeys", [...includedGenres].sort().join(","));
    if (excludedGenres.size)
      params.set("excludeGenreKeys", [...excludedGenres].sort().join(","));
    emit("params", params);
    const mode = all ? "all" : lib ? "libria" : "shiki",
      queryData = Object.fromEntries(params);
    const completedOnly = queryData.status === "released",
      filterStatus = (list) =>
        completedOnly ? list.filter(completedTitle) : list;
    let warm = null;
    if (window.anikai?.peekCatalog) {
      try {
        warm = await window.anikai.peekCatalog(mode, queryData);
      } catch {}
      if (n !== request || view !== "catalog") return;
      if (warm && Array.isArray(warm.list)) {
        warm = { ...warm, list: filterStatus(warm.list) };
        renderCards(warm.list, { initial: true });
        catalogMode = "cache";
        setStatus(
          "catalogStatus",
          "Сохранённый каталог · " +
            warm.list.length +
            " на странице · обновляем данные…",
          true,
        );
      }
    }
    try {
      let list,
        more,
        partial = [],
        cached = [];
      if (window.anikai?.catalogSnapshot) {
        const preview = ({ name, list }) => {
          if (n !== request || view !== "catalog") return;
          const visible = filterStatus(list);
          if (!visible.length) return;
          renderCards(visible, { initial: true });
          setStatus("catalogStatus", name + " · загружаем второй каталог…");
        };
        const snapshot = window.anikai.catalogSnapshot(
          mode, queryData, all && !warm ? preview : undefined,
        );
        if (checkCacheFirst && !warm) renderCards(localList(q), { initial: true });
        let r = await snapshot;
        list = r.list;
        more = r.hasMore;
        partial = r.errors || [];
        cached = r.cached || [];
      } else if (all) {
        let r = await window.anikai.multiCatalog(Object.fromEntries(params));
        list = r.list;
        more = r.hasMore;
        partial = r.errors || [];
      } else if (lib) {
        if (!window.anikai?.libriaCatalog)
          throw Error("Требуется desktop-сборка");
        let r = await window.anikai.libriaCatalog(Object.fromEntries(params));
        list = r.list;
        more = r.hasMore;
      } else if (window.anikai) {
        list = await window.anikai.catalog(Object.fromEntries(params));
      } else {
        if (genre) throw Error("Жанровый фильтр требует десктопной сборки");
        const response = await fetch(BASE + "/api/animes?" + params, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10000),
          ]),
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw Error("HTTP " + response.status);
        list = await response.json();
      }
      if (!Array.isArray(list)) throw Error("Некорректный ответ");
      if (n !== request || view !== "catalog") return;
      hasMore = more ?? list.length === LIMIT;
      list = filterStatus(list);
      renderCards(list);
      catalogMode = cached.length ? "cache" : "online";
      setStatus(
        "catalogStatus",
        (cached.length ? "Сохранённый каталог · " : "") +
          (all ? "Shikimori + AniLiberty" : lib ? "AniLiberty" : "Shikimori") +
          (genre ? " · " + genreLabel : "") +
          (!list.length
            ? " · Ничего не найдено, попробуйте изменить фильтры"
            : "") +
          (excludedGenres.size && (all || lib)
            ? " · AniLiberty: исключения применены к текущей странице"
            : "") +
          (partial.length ? " · " + partial.join("; ") : "") +
          (cached.length
            ? " · Кэш: " +
              cached
                .map(
                  (x) => x.name + " " + new Date(x.at).toLocaleString("ru-RU"),
                )
                .join("; ")
            : ""),
        !!(partial.length || cached.length),
      );
      $("next").disabled = !hasMore;
    } catch (e) {
      if (n !== request || view !== "catalog") return;
      report("catalog", lib ? "libria-unavailable" : "shiki-unavailable");
      if (warm && Array.isArray(warm.list)) {
        delete $("studioPage").dataset.pending;
        catalogMode = "cache";
        hasMore = !!warm.hasMore;
        $("next").disabled = !hasMore;
        setStatus(
          "catalogStatus",
          "Сохранённый каталог · не удалось обновить · " +
            warm.list.length +
            " на странице",
          true,
        );
        return;
      }
      catalogMode = "local";
      if (lib) {
        renderCards([]);
        hasMore = false;
        $("next").disabled = true;
        setStatus(
          "catalogStatus",
          "AniLiberty недоступен: " +
            e.message +
            ". Выберите Shikimori или повторите поиск.",
          true,
        );
        return;
      }
      let list = localList(q);
      if (page > 1) {
        page = 1;
        $("pageLabel").textContent = "Страница 1";
        $("prev").disabled = true;
      }
      hasMore = false;
      renderCards(list);
      $("next").disabled = true;
      setStatus("catalogStatus", "Офлайн · встроенная подборка", true);
    }
  }
  function changeView(v, query = "", returning = false) {
    saveProgress(true);
    detailFailed = false;
    if (!document.body.classList.contains("mini")) {
      stopVideo();
      ++detailRequest;
      remoteEpisodes = [];
    }
    view = v;
    emit("view", v, returning);
    $("catalogView").hidden = false;
    $("detailView").hidden = true;
    document
      .querySelectorAll("[data-view]")
      .forEach((x) =>
        x.classList.toggle(
          "active",
          x.dataset.view === v && !x.classList.contains("logo"),
        ),
      );
    $("navMore").classList.toggle(
      "active",
      ["continue", "recommendations"].includes(v),
    );
    if (!returning) {
      page = 1;
      if (v === "catalog" && !$("year").checkValidity()) $("year").value = "";
    }
    document.querySelectorAll(".nav-links [data-view]").forEach((b) => {
      if (b.dataset.view === v) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    $("search").value = query;
    updateLayoutHint();
    if (returning && v === "catalog" && !catalogPending) {
      // Keep the existing results and any expanded batches when returning from a title.
      updateHomeVisibility();
      for (const f of $("cards").querySelectorAll(".fav"))
        paintFavorite(f, {
          id: f.dataset.id,
          name: f.parentNode.querySelector("h3").textContent,
        });
      if (featuredList.length) showFeatured();
      restoreScroll();
    } else {
      const job = loadCatalog();
      if (returning) job?.then(restoreScroll);
      else window.scrollTo(0, 0);
    }
    function restoreScroll() {
      if (view !== v) return;
      if (backFocus?.isConnected) backFocus.focus({ preventScroll: true });
      window.scrollTo(0, backScroll);
    }
  }
  function renderDetailTop() {
    emit("metadata", current);
    let d = $("detailTop");
    d.replaceChildren();
    let c = cover(current),
      p = el(c ? "img" : "div", "detailcover");
    if (c) {
      p.src = c;
      p.alt = title(current);
      p.onerror = () => {
        let x = el("div", "detailcover");
        p.replaceWith(x);
      };
    }
    let r = el("div", "detail-copy");
    r.append(
      el(
        "div",
        "kicker",
        current.demo
          ? "Проверка воспроизведения"
          : statusNames[current.status] || "Аниме",
      ),
      el("h1", "", title(current)),
      el("div", "sub", current.name || ""),
      el("p", "", info(current)),
    );
    if (!current.demo) {
      let f = el(
        "button",
        "",
        favorites[current.id] ? "♥ В избранном" : "♡ В избранное",
      );
      f.onclick = () => toggleFav(current);
      let actions = el("div", "detail-actions");
      actions.append(f);
      r.append(actions);
      let st = el("select");
      st.setAttribute("aria-label", "Статус в медиатеке");
      for (const v of ["Не добавлено", ...libraryStatuses]) option(st, v, v);
      st.value = library[current.id]?.status || "Не добавлено";
      st.onchange = () => {
        if (st.value === "Не добавлено") delete library[current.id];
        else
          library[current.id] = {
            ...library[current.id],
            anime: current,
            status: st.value,
            updated: Date.now(),
          };
        put("library", library);
        renderDetailTop();
      };
      actions.append(st);
      let rate = el("select");
      rate.setAttribute("aria-label", "Ваша оценка");
      option(rate, "0", "Без оценки");
      for (let i = 1; i <= 10; i++) option(rate, String(i), i + " / 10");
      rate.value = String(library[current.id]?.rating || 0);
      rate.disabled = !library[current.id];
      rate.title = "Сначала добавьте тайтл в медиатеку";
      rate.onchange = () => {
        if (!library[current.id]) return;
        library[current.id] = {
          ...library[current.id],
          rating: Number(rate.value),
          updated: Date.now(),
        };
        put("library", library);
      };
      actions.append(rate);
      const description =
        current.description || featuredDescriptions.get(current.id);
      if (description) {
        let desc = el(
          "p",
          "detail-desc",
          String(description).replace(/\[[^\]]+\]/g, ""),
        );
        r.append(desc);
      }
      if (Array.isArray(current.genres) && current.genres.length)
        r.append(
          el(
            "p",
            "sub",
            current.genres.map((g) => g?.russian || g?.name).join(" · "),
          ),
        );
      let metadata = [
        current.score && Number(current.score) > 0
          ? "Рейтинг " + Number(current.score).toFixed(1)
          : "",
        current.kind !== "movie" && current.duration
          ? "Серия " + current.duration + " мин."
          : "",
        current.rating ? "Возраст: " + current.rating : "",
        studioNames(current).length
          ? "Студия: " + studioNames(current).join(", ")
          : "",
        current.episodes_aired ? "Вышло серий: " + current.episodes_aired : "",
      ].filter(Boolean);
      if (metadata.length) r.append(el("p", "sub", metadata.join(" · ")));
      let group = el("select");
      group.setAttribute("aria-label", "Добавить в коллекцию");
      option(group, "", "Добавить в коллекцию…");
      for (const [id, c] of Object.entries(settings.collections))
        option(group, id, c.name + (c.items?.[current.id] ? " ✓" : ""));
      group.onchange = () => {
        let c = settings.collections[group.value];
        if (!c) return;
        c.items ??= {};
        c.items[current.id] = current;
        put("settings", settings);
        renderDetailTop();
      };
      actions.append(group);
    }
    d.append(p, r);
  }
  function progressIds(a = current) {
    return sourceTitleIds(a, settings.confirmedLinks || {});
  }
  function historyRow(a = current) {
    return progressIds(a)
      .map((id) => history[id])
      .filter(Boolean)
      .sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  }
  function episodeState(n) {
    return progressIds()
      .map((id) => episodeRecord(history[id], n))
      .reduce(
        (acc, r) => ({
          watched: acc.watched || !!r.watched,
          positions: [
            ...acc.positions,
            ...(Array.isArray(r.positions) ? r.positions : []),
          ],
        }),
        { watched: false, positions: [] },
      );
  }
  function savedPosition(n, source) {
    return episodePosition({ episodes: { [n]: episodeState(n) } }, n, source);
  }
  function setWatched(flag) {
    if (!current || current.demo) return;
    let id = String(current.id);
    let row = history[id] || historyRow();
    history[id] = writeEpisode(row, current, episode, null, undefined, flag);
    if (!flag)
      for (const alias of progressIds().filter((x) => x !== id)) {
        if (history[alias])
          history[alias] = writeEpisode(
            history[alias],
            history[alias].anime,
            episode,
            null,
            undefined,
            false,
          );
      }
    put("history", history);
    renderEpisodes();
  }
  function episodeButton(b, n) {
    let r = episodeState(n);
    b.classList.toggle("watched", r.watched);
    b.classList.toggle(
      "in-progress",
      !r.watched && r.positions.some((x) => x?.time > 0),
    );
    if (r.watched) b.textContent = n + " ✓";
    b.setAttribute(
      "aria-label",
      "Серия " +
        n +
        (r.watched
          ? " — просмотрено"
          : r.positions.some((x) => x?.time > 0)
            ? " — начато"
            : ""),
    );
    return b;
  }
  function singleMovie(a = current) {
    return (
      a?.kind === "movie" &&
      a.episodes === 1 &&
      (a !== current || remoteEpisodes.length <= 1)
    );
  }
  function refreshWatchedButton() {
    let w = $("markWatched");
    w.disabled = !!current?.demo;
    w.textContent = episodeState(episode).watched
      ? "✓ Просмотрено · снять отметку"
      : singleMovie()
        ? "Отметить фильм просмотренным"
        : "Отметить серию просмотренной";
  }
  $("markWatched").onclick = () => setWatched(!episodeState(episode).watched);
  function count() {
    return Math.max(
      1,
      current.episodes || current.episodes_aired || 1,
      ...remoteEpisodes
        .filter((e) => Number.isInteger(e.ordinal))
        .map((e) => e.ordinal),
      ...episodeList()
        .map((e) => e.ordinal)
        .filter(Number.isInteger),
    );
  }
  function isRemote(a) {
    return a?.provider === "libria";
  }
  function renderEpisodes() {
    renderVoicePages(
      $("voicePanel"),
      current.demo ? 0 : current.shikimoriId || current.id,
      String(current.aired_on || "").slice(0, 4),
      episode,
      window.anikai?.openVoice &&
        (async (site, path) => {
          await window.anikai.openVoice(site, path);
          if (!video.paused && !$("watchParty").classList.contains("connected"))
            video.pause();
        }),
    );
    refreshWatchedButton();
    const movie = singleMovie();
    $("detailView").classList.toggle("single-movie", movie);
    $("overlay").querySelector(".sub").textContent = movie
      ? "Для фильма пока нет подключённого потока."
      : "Для этой серии пока нет подключённого потока.";
    if (movie && (!isRemote(current) || remoteEpisodes.length === 1)) {
      $("episodeTitle").textContent = "Фильм";
      $("episodes").replaceChildren();
      $("epInfo").textContent = episodeState(episode).watched
        ? "Фильм просмотрен"
        : info(current);
      $("prevEp").disabled = $("nextEp").disabled = true;
      return;
    }
    if (isRemote(current)) {
      let items = episodeList();
      $("episodes").replaceChildren();
      for (const e of items) {
        let b = el(
          "button",
          e.ordinal === episode ? "active" : "",
          String(e.ordinal),
        );
        b.title = sourcesForEpisode(sources, ids(), e.ordinal, e.sources).length
          ? e.name || "Видео доступно"
          : "Нет видеопотока";
        b.onclick = () => chooseEpisode(e.ordinal);
        $("episodes").append(episodeButton(b, e.ordinal));
      }
      $("episodeTitle").textContent = "Опубликованные серии · " + items.length;
      $("epInfo").textContent = items.length
        ? "Выбрана серия " + episode
        : "Список серий пока не загружен";
      let idx = items.findIndex((e) => e.ordinal === episode);
      $("prevEp").disabled = idx <= 0;
      $("nextEp").disabled = idx < 0 || idx === items.length - 1;
      return;
    }
    let c = count();
    $("episodes").replaceChildren();
    let lo = Math.max(1, episode - 80),
      hi = Math.min(c, lo + 159);
    if (lo > 1) {
      let b = el("button", "", "…");
      b.onclick = () => chooseEpisode(Math.max(1, lo - 1));
      $("episodes").append(b);
    }
    for (let i = lo; i <= hi; i++) {
      let b = el("button", i === episode ? "active" : "", String(i));
      b.title = sourcesForEpisode(
        sources,
        ids(),
        i,
        remoteEpisodes.find((e) => e.ordinal === i)?.sources || [],
      ).length
        ? "Есть источник"
        : "Серия " + i;
      b.onclick = () => chooseEpisode(i);
      $("episodes").append(episodeButton(b, i));
    }
    if (hi < c) {
      let b = el("button", "", "…");
      b.onclick = () => chooseEpisode(hi + 1);
      $("episodes").append(b);
    }
    $("episodeTitle").textContent =
      "Серии · " + (current.episodes || current.episodes_aired ? c : "?");
    $("epInfo").textContent =
      "Выбрана серия " +
      episode +
      (current.episodes || current.episodes_aired
        ? " из " + c
        : " · число серий неизвестно");
    $("prevEp").disabled = episode <= 1;
    $("nextEp").disabled =
      episode >= c && !!(current.episodes || current.episodes_aired);
  }
  function openAnime(a) {
    document.body.classList.remove("mini");
    $("yummyDetail").onclick = () =>
      openYummy(current?.provider === "yummy" ? current.alias : undefined);
    triedSources.clear();
    saveProgress(true);
    detailFailed = false;
    stopVideo();
    remoteEpisodes = [];
    let dr = ++detailRequest;
    if (view !== "detail") {
      backView = view;
      backScroll = window.scrollY;
      backFocus = document.activeElement;
      backSearch = lastQuery;
    }
    current = a;
    for (const id of [
      "localVideo",
      "localSeason",
      "importProvider",
      "addSource",
    ])
      $(id).disabled = !!a.demo;
    view = "detail";
    voiceLibrary.reset();
    emit("detail", a);
    applyTitlePrefs();
    loadRelated(a, dr);
    loadOfficial(a, dr);
    ++request;
    if (controller) controller.abort();
    $("layoutHint").hidden = true;
    $("catalogView").hidden = true;
    $("detailView").hidden = false;
    episode = historyRow(a)?.episode || 1;
    if (!Number.isFinite(episode) || episode < 1) episode = 1;
    if (singleMovie()) episode = 1;
    else if (!isRemote(a) && a.episodes > 0)
      episode = Math.min(episode, count());
    $("official").href =
      "https://www.crunchyroll.com/search?q=" +
      encodeURIComponent(a.name || title(a));
    renderDetailTop();
    renderEpisodes();
    loadSources();
    window.scrollTo(0, 0);
    $("findLibria").hidden = a.provider === "libria" || !!a.demo;
    if (isRemote(a)) {
      setStatus("playerStatus", "Получаем опубликованные серии…");
      if (!window.anikai?.libriaDetails) {
        setStatus("playerStatus", "Требуется desktop-сборка.", true);
        return;
      }
      window.anikai
        .libriaDetails(a.providerId)
        .then((r) => {
          if (view !== "detail" || dr !== detailRequest) return;
          current = { ...current, ...r.anime };
          remoteEpisodes = r.episodes;
          if (current.shikimoriId) {
            loadOfficial(current, dr);
            loadRelated(current, dr);
          }
          if (
            !episodeList().some((e) => e.ordinal === episode) &&
            episodeList().length
          )
            episode = episodeList()[0].ordinal;
          renderDetailTop();
          renderEpisodes();
          loadSources();
        })
        .catch((e) => {
          if (view === "detail" && dr === detailRequest) {
            detailFailed = true;
            report("catalog", "episode-request-failed");
            setStatus("playerStatus", "Серии недоступны: " + e.message, true);
            updateRecovery();
          }
        });
      return;
    }
    if (window.anikai?.details && !a.demo && Number.isSafeInteger(a.id))
      window.anikai
        .details(a.id)
        .then((d) => {
          if (
            view === "detail" &&
            dr === detailRequest &&
            current.id === a.id
          ) {
            current = { ...current, ...d };
            renderDetailTop();
            renderEpisodes();
          }
        })
        .catch(() => {});
    if (!a.demo && Number.isSafeInteger(a.id) && window.anikai?.linkedDetails) {
      window.anikai
        .linkedDetails({ id: a.id })
        .then((r) => {
          if (view !== "detail" || dr !== detailRequest || !r) return;
          current = {
            ...current,
            linkedLibria: r.anime.providerId,
            matchedLibria:
              r.matchedReleases ||
              (r.anime.shikimoriId === a.id ? [r.anime.providerId] : undefined),
          };
          if (r.matchedReleases) {
            delete settings.confirmedLinks[String(a.id)];
          } else if (
            !rememberLink(
              (settings.confirmedLinks ??= {}),
              a.id,
              r.anime.providerId,
            )
          ) {
            delete settings.confirmedLinks[String(a.id)];
            for (const k of Object.keys(settings.confirmedLinks))
              if (settings.confirmedLinks[k] === "libria-" + r.anime.providerId)
                delete settings.confirmedLinks[k];
          }
          put("settings", settings);
          remoteEpisodes = r.episodes;
          renderDetailTop();
          renderEpisodes();
          renderProviderOverview();
          refreshCurrentSources();
          setStatus(
            "playerStatus",
            (r.matchedReleases
              ? "Найдено версий AniLiberty: " +
                r.matchedReleases.length +
                (r.partial ? " (неполный поиск)" : "")
              : "Найден совпадающий релиз AniLiberty") +
              " · " +
              remoteEpisodes.length +
              " опубликованных серий",
          );
        })
        .catch(() => {
          if (view === "detail" && dr === detailRequest && !selectedSource)
            setStatus(
              "playerStatus",
              "Автоматическое сопоставление недоступно. Можно выбрать источник вручную.",
              true,
            );
        });
    }
  }
  function stepEpisode(dir, forcePlay = false) {
    if (isRemote(current)) {
      let items = episodeList();
      let idx = items.findIndex((e) => e.ordinal === episode);
      let target = items[idx + dir];
      if (idx >= 0 && target) chooseEpisode(target.ordinal, forcePlay);
    } else if (episode + dir >= 1 && episode + dir <= count())
      chooseEpisode(episode + dir, forcePlay);
  }
  function chooseEpisode(i, forcePlay = false) {
    triedSources.clear();
    if (
      i <= 0 ||
      (isRemote(current) && !episodeList().some((e) => e.ordinal === i))
    )
      return;
    saveProgress(true);
    episode = i;
    renderEpisodes();
    loadSources(undefined, forcePlay);
  }
  function pictureInPictureSupported() {
    return (
      !!document.pictureInPictureEnabled &&
      typeof video.requestPictureInPicture === "function" &&
      typeof document.exitPictureInPicture === "function"
    );
  }
  function pictureInPictureActive() {
    return document.pictureInPictureElement === video;
  }
  function syncPictureInPicture() {
    const supported = pictureInPictureSupported();
    const active = pictureInPictureActive();
    const ready = !!video.videoWidth;
    const unavailable = !supported
      ? "«Картинка в картинке» не поддерживается на этом устройстве."
      : !ready && !active
        ? "Загрузите видео, чтобы включить «Картинку в картинке»."
        : "";
    for (const id of ["pip", "playerPip"]) {
      const button = $(id);
      button.disabled = !active && (!supported || !ready);
      button.title = active
        ? "Вернуться в плеер"
        : unavailable || "Картинка в картинке";
      button.setAttribute("aria-label", button.title);
    }
    $("pip").textContent = active
      ? "Вернуться в плеер"
      : "Картинка в картинке";
    $("pipHint").textContent = unavailable;
    $("pipHint").hidden = !unavailable;
  }
  async function togglePictureInPicture() {
    if (!pictureInPictureSupported()) {
      syncPictureInPicture();
      setStatus(
        "playerStatus",
        "«Картинка в картинке» не поддерживается на этом устройстве.",
        true,
      );
      return;
    }
    if (!video.videoWidth && !pictureInPictureActive()) {
      syncPictureInPicture();
      setStatus("playerStatus", "Сначала дождитесь загрузки видео.", true);
      return;
    }
    try {
      if (pictureInPictureActive()) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      setStatus("playerStatus", "Режим недоступен для текущего видео.", true);
    }
    syncPictureInPicture();
  }
  function stopVideo(preservePictureInPicture = false) {
    const keepVideoElement =
      preservePictureInPicture && pictureInPictureActive();
    emit("stop");
    stableSample = null;
    clearReconnect();
    sessionKey = "";
    $("skipSegment").hidden = true;
    ++playbackGeneration;
    if (pendingMetadata) {
      video.removeEventListener("loadedmetadata", pendingMetadata.onLoad);
      pendingMetadata = null;
    }
    if (hls) {
      const old = hls;
      hls = null;
      try {
        old.destroy();
      } catch {
        report("hls", "dispose-failed");
      }
    }
    if (dash) {
      const old = dash;
      dash = null;
      try {
        // Each source creates a new player. reset() keeps its context for reuse.
        old.destroy();
      } catch {
        report("dash", "dispose-failed");
        try {
          old.reset();
        } catch {}
      }
    }
    video.pause();
    if (!keepVideoElement) {
      video.removeAttribute("src");
      video.removeAttribute("crossorigin");
      video.load();
    }
    sessionKey = "";
    selectedSource = null;
    selectedHeight = 0;
    lastPosition = 0;
    playIntent = false;
    updateRecovery();
  }
  function resetControls() {
    $("trackShortcuts").replaceChildren();
    $("trackShortcuts").hidden = true;
    $("subs").replaceChildren();
    option($("subs"), "-1", "Выкл.");
    $("subs").disabled = true;
    for (let [id, msg] of [
      ["quality", "Авто / исходное"],
      ["audio", "Дорожка по умолчанию"],
    ]) {
      $(id).replaceChildren();
      option($(id), "-1", msg);
      $(id).disabled = true;
    }
  }
  function loadSources(preferred, forcePlay = false) {
    renderProviderOverview();
    resetSourceChecks();
    triedSources.clear();
    autoSkippedSegments.clear();
    let list = activeSources();
    stopVideo(!!list.length);
    resetControls();
    $("dub").replaceChildren();
    if (!list.length) {
      voiceLibrary.render([], null);
      option($("dub"), "", "Нет подключённых озвучек");
      $("dub").disabled = true;
      $("overlay").hidden = false;
      $("removeSource").disabled = true;
      $("resume").disabled = true;
      setStatus(
        "playerStatus",
        singleMovie()
          ? "Подключите источник фильма или выберите локальное видео."
          : "Добавьте источник для этой серии.",
      );
      return;
    }
    $("dub").disabled = false;
    list.forEach((s) => option($("dub"), s.id, s.name));
    let h = historyRow();
    let chosen = favoriteVoiceSource(list, {
      preferredId: preferred,
      favorite: preferredStudio(),
      rememberedId: h?.episode === episode ? h.source : "",
      hasPosition: (source) => !!savedPosition(episode, source),
    });
    $("dub").value = chosen.id;
    let pos = savedPosition(episode, chosen);
    startSource(
      chosen,
      0,
      episodeState(episode).watched ? 0 : pos?.time || 0,
      forcePlay || settings.autoPlay,
    );
  }
  function showVoiceTracks(restore = false) {
    const row = $("trackShortcuts"),
      audio = $("audio");
    row.replaceChildren();
    row.hidden = true;
    const tracks = [...audio.options].filter((o) => o.value !== "-1");
    if (tracks.length < 2) return;
    const target = pref().voiceTrack ?? voiceStudio(preferredStudio());
    const matches = target
      ? tracks.filter((o) => voiceStudio(o.textContent) === target)
      : [];
    if (restore && matches.length === 1 && matches[0].value !== audio.value) {
      audio.value = matches[0].value;
      applyAudio();
    }
    const names = tracks.map((o) => voiceStudio(o.textContent));
    if (!names.some(Boolean) && (hls || dash)) return;
    row.append(el("strong", "", "Озвучка"));
    tracks.forEach((o, i) => {
      const name = names[i];
      const b = el(
        "button",
        "",
        name && names.filter((x) => x === name).length === 1
          ? name
          : o.textContent,
      );
      b.type = "button";
      b.title = o.textContent;
      b.setAttribute("aria-pressed", String(audio.value === o.value));
      b.onclick = () => {
        audio.value = o.value;
        audio.dispatchEvent(new Event("change"));
      };
      row.append(b);
    });
    row.hidden = false;
  }
  function refreshTracks(restore = false) {
    if (!hls) return;
    let a = $("audio");
    a.replaceChildren();
    if (hls.audioTracks.length) {
      hls.audioTracks.forEach((t, i) => option(a, String(i), audioTitle(t, i)));
      a.value = String(hls.audioTrack >= 0 ? hls.audioTrack : 0);
      a.disabled = hls.audioTracks.length < 2;
    } else {
      option(a, "-1", "Дорожка по умолчанию");
      a.disabled = true;
    }
    showVoiceTracks(restore);
  }
  function refreshSubs() {
    if (!hls) return;
    let sub = $("subs");
    sub.replaceChildren();
    option(sub, "-1", "Выкл.");
    hls.subtitleTracks.forEach((t, i) =>
      option(
        sub,
        String(i),
        [t.name, t.lang].filter(Boolean).join(" · ") || "Субтитры " + (i + 1),
      ),
    );
    sub.value = String(hls.subtitleTrack);
    sub.disabled = !hls.subtitleTracks.length;
  }
  function waitForMetadata(position) {
    // At most one cancellable listener, including during decoder recovery.
    if (pendingMetadata) {
      pendingMetadata.position = position;
      return;
    }
    const generation = playbackGeneration;
    const valid = () => generation === playbackGeneration;
    const onLoad = () => {
      if (!valid()) return;
      const target = pendingMetadata.position;
      pendingMetadata = null;
      if (target)
        try {
          video.currentTime = Math.min(
            target,
            Number.isFinite(video.duration)
              ? Math.max(0, video.duration - 1)
              : target,
          );
        } catch {}
      if (playIntent)
        video.play().catch(() => {
          if (valid()) setStatus("playerStatus", "Нажмите ▶ для просмотра.");
        });
    };
    pendingMetadata = { position, onLoad };
    video.addEventListener("loadedmetadata", onLoad, { once: true });
  }
  function startSource(
    s,
    requestedQuality = 0,
    position = 0,
    playAfter = false,
    attempt = 0,
  ) {
    stopVideo(true);
    resetControls();
    selectedSource = s;
    lastSave = 0;
    voiceLibrary.render(activeSources(), s);
    emit("source", s);
    playbackEvidence = {
      kind: current.demo
        ? s.id
        : s.type === "hls"
          ? "online-hls"
          : s.type === "dash"
            ? "online-dash"
            : "other",
      manifest: false,
      segment: false,
      decoded: false,
      progress: false,
    };
    let generation = playbackGeneration,
      url = s.url;
    lastPosition = position;
    playIntent = !!playAfter;
    mediaRecovery = 0;
    reconnectAttempt = attempt;
    if (s.variants?.length) {
      let target = requestedQuality || preferredHeight() || 0;
      let variant = variantFor(s.variants, target, nextPrefs(settings).cap);
      if (!variant) {
        failPlayback("invalid-variants", "Нет подходящих вариантов видео.");
        return;
      }
      url = variant.url;
      selectedHeight = variant.height;
      let q = $("quality");
      q.replaceChildren();
      option(q, "-1", "Авто · " + variant.height + "p");
      s.variants.forEach((v) => option(q, String(v.height), v.height + "p"));
      q.value = target > 0 ? String(variant.height) : "-1";
      q.disabled = s.variants.length < 2;
    }
    let valid = () => generation === playbackGeneration && selectedSource === s;
    waitForMetadata(position);
    sessionKey = key();
    $("overlay").hidden = true;
    $("removeSource").disabled = !!current.demo || !!s.managed;
    $("resume").disabled = false;
    setStatus("playerStatus", "Подключение: " + s.name);
    report("playback", "source-selected");
    updateRecovery();
    let isHls =
      s.type === "hls" ||
      (s.type !== "file" && /\.m3u8(?:[?#]|$)/i.test(s.url));
    if (
      s.type === "dash" ||
      (s.type === "auto" && /\.mpd(?:[?#]|$)/i.test(url))
    ) {
      startDash(url, valid, s, requestedQuality);
    } else if (isHls && window.Hls && Hls.isSupported()) {
      let instance = new Hls(hlsBufferProfile(settings.bufferProfile));
      hls = instance;
      let active = () => valid() && hls === instance;
      instance.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!active()) return;
        let q = $("quality");
        if (!s.variants?.length) {
          q.replaceChildren();
          option(q, "-1", "Авто");
          instance.levels.forEach((l, i) =>
            option(
              q,
              String(i),
              (l.height ? l.height + "p" : "Поток " + (i + 1)) +
                (l.bitrate
                  ? " · " + Math.round(l.bitrate / 1000) + " кбит/с"
                  : ""),
            ),
          );
          q.disabled = instance.levels.length < 2;
          let target = requestedQuality || preferredHeight();
          let qi = instance.levels.findIndex((l) => l.height === target);
          if (qi >= 0) {
            instance.currentLevel = qi;
            q.value = String(qi);
          } else
            instance.autoLevelCapping = hlsCapIndex(
              instance.levels,
              nextPrefs(settings).cap,
            );
        }
        refreshTracks(true);
        refreshSubs();
        playbackEvidence.manifest = true;
        report("playback", "manifest-parsed");
        setStatus("playerStatus", "Поток готов. Нажмите ▶ для просмотра.");
      });
      if (Hls.Events.FRAG_BUFFERED)
        instance.on(Hls.Events.FRAG_BUFFERED, () => {
          if (active() && !playbackEvidence.segment) {
            playbackEvidence.segment = true;
            report("playback", "segment-buffered");
          }
        });
      instance.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        if (active()) refreshTracks(true);
      });
      instance.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
        if (active()) refreshSubs();
      });
      instance.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
        if (active()) refreshTracks();
      });
      instance.on(Hls.Events.ERROR, (_, data) => {
        if (!active() || !data.fatal) return;
        report("hls", data.details || "fatal");
        if (
          data.type === "networkError" &&
          scheduleReconnect("network", data.response?.code)
        )
          return;
        if (
          data.type === "mediaError" &&
          mediaRecovery++ === 0 &&
          typeof instance.recoverMediaError === "function"
        ) {
          setStatus("playerStatus", "Восстанавливаем декодирование…");
          instance.recoverMediaError();
          return;
        }
        failPlayback(
          data.details || "hls-error",
          "Не удалось открыть HLS: " +
            (data.details || "ошибка") +
            ". Повторите подключение или выберите другое доступное качество.",
        );
      });
      instance.loadSource(
        s.id === "demo-local-hls" ? new URL(url, location.href).href : url,
      );
      instance.attachMedia(video);
    } else if (isHls && !video.canPlayType("application/vnd.apple.mpegurl")) {
      failPlayback(
        "hls-unsupported",
        "Этот браузер не поддерживает HLS, либо библиотека не загрузилась.",
      );
    } else {
      if (url.startsWith("anikai-media://")) video.crossOrigin = "anonymous";
      video.src = url;
      setStatus(
        "playerStatus",
        isHls
          ? "Нативный HLS: ручное качество может быть недоступно."
          : "Обычный видеофайл: качество задано источником.",
      );
    }
    video.playbackRate = Number($("speed").value);
    if (playIntent) watchStall();
  }
  function updateSkip() {
    let r = skipRange(selectedSource, video.currentTime, video.duration);
    $("skipSegment").hidden = !r;
    if (r) {
      $("skipSegment").textContent =
        r.key === "opening" ? "Пропустить опенинг ↗" : "Пропустить эндинг ↗";
      const marker = autoSkipMarker(r, settings, autoSkippedSegments);
      if (
        marker &&
        !video.paused &&
        !autoSkippedSegments.has(marker)
      ) {
        autoSkippedSegments.add(marker);
        video.currentTime = r.stop;
      }
    }
  }
  video.addEventListener("timeupdate", updateSkip);
  video.addEventListener("loadedmetadata", updateSkip);
  $("skipSegment").onclick = () => {
    let r = skipRange(selectedSource, video.currentTime, video.duration);
    if (r) {
      video.currentTime = r.stop;
      updateSkip();
    }
  };
  $("importProvider").onclick = () => {
    if (current && !current.demo) $("providerFile").click();
  };
  $("providerFile").onchange = async () => {
    let file = $("providerFile").files[0],
      target = current?.id,
      ep = episode;
    try {
      if (!file) return;
      if (file.size > 1000000) throw Error("Файл больше 1 МБ");
      let raw = JSON.parse(await file.text());
      let season = parseSeasonManifest(raw);
      let groups = season
        ? season.episodes
        : [{ ordinal: ep, sources: parseManifest(raw) }];
      if (view !== "detail" || current?.id !== target || episode !== ep)
        throw Error("Тайтл или серия изменились");
      if (
        !isRemote(current) &&
        groups.some((e) => !Number.isInteger(e.ordinal))
      )
        throw Error("Для этого каталога поддерживаются целые номера серий");
      let total = groups.reduce((n, e) => n + e.sources.length, 0);
      if (
        !confirm(
          (season
            ? "Манифест «" +
              season.title +
              "» → «" +
              title(current) +
              "». Серий: " +
              groups.length
            : "Серия " + ep) +
            ". Источников: " +
            total +
            ". Подтвердите совпадение сезона и право на использование.",
        )
      )
        return;
      if (feedCommitPending) throw Error("Дождитесь сохранения каталога");
      let added = 0;
      for (let group of groups) {
        let k = target + ":" + group.ordinal;
        let r = mergeSources(sources[k] || [], group.sources);
        sources[k] = r.list;
        added += r.added;
      }
      put("sources", sources);
      if (season && !activeSources().length) episode = groups[0].ordinal;
      renderEpisodes();
      loadSources();
      setStatus(
        "playerStatus",
        "Добавлено источников: " + added + " · серии: " + groups.length,
      );
    } catch (e) {
      setStatus("playerStatus", "Импорт: " + e.message, true);
    } finally {
      $("providerFile").value = "";
    }
  };
  $("localSeason").onclick = () => {
    if (!current || current.demo) return;
    $("localStart").value = String(Math.ceil(episode));
    $("localStudio").value = "";
    $("localSeasonDialog").showModal();
  };
  $("localSeasonForm").onsubmit = async (e) => {
    e.preventDefault();
    let target = current?.id,
      first = Number($("localStart").value),
      studio = $("localStudio").value.trim();
    if (!Number.isInteger(first) || first < 1 || first > 10000 || !studio)
      return;
    if (!window.anikai?.pickVideos) {
      setStatus("playerStatus", "Требуется десктопная сборка.", true);
      $("localSeasonDialog").close();
      return;
    }
    $("localSeasonDialog").close();
    try {
      let files = await window.anikai.pickVideos();
      if (!files?.length) return;
      if (view !== "detail" || current?.id !== target)
        throw Error("Тайтл изменился");
      if (first + files.length - 1 > 10000)
        throw Error("Слишком большой номер серии");
      const numbers =
        first === 1 && $("autoEpisode").checked ? detectEpisodes(files) : null;
      const number = (i) => numbers?.[i] ?? first + i;
      let preview = files
        .slice(0, 12)
        .map((f, i) => number(i) + " — " + f.name)
        .join("\n");
      if (
        !confirm(
          (numbers
            ? "Сопоставить распознанные серии «"
            : "Сопоставить файлы по порядку имени с сериями «") +
            title(current) +
            "»?\n" +
            preview +
            (files.length > 12 ? "\n… всего " + files.length : "") +
            "\nПроверьте порядок и сезон.",
        )
      )
        return;
      if (feedCommitPending) throw Error("Дождитесь сохранения каталога");
      let added = 0;
      for (let [i, f] of files.entries()) {
        let k = target + ":" + number(i);
        let r = mergeSources(sources[k] || [], [
          {
            id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join(""),
            name: "Локально · " + studio + " · " + f.name,
            studio,
            provider: "Локальные файлы",
            url: f.url,
            type: "file",
          },
        ]);
        sources[k] = r.list;
        added += r.added;
      }
      put("sources", sources);
      episode = number(0);
      renderEpisodes();
      loadSources();
      setStatus("playerStatus", "Добавлено локальных серий: " + added);
    } catch (e) {
      setStatus("playerStatus", "Локальный сезон: " + e.message, true);
    }
  };
  $("cancelLocalSeason").onclick = () => $("localSeasonDialog").close();
  function saveProgress(force = false) {
    if (
      !current ||
      current.demo ||
      !selectedSource ||
      !sessionKey ||
      sessionKey !== key() ||
      pendingMetadata ||
      video.readyState < 1 ||
      !Number.isFinite(video.currentTime) ||
      video.currentTime < 1
    )
      return;
    let now = Date.now();
    const interval = window.anikai?.saveProgress ? 1000 : 4000;
    if (!force && now - lastSave < interval && now >= lastSave) return;
    lastSave = now;
    history[current.id] = writeEpisode(
      history[current.id] || historyRow(),
      current,
      episode,
      selectedSource,
      video.currentTime,
      undefined,
      now,
    );
    put("history", history, history[current.id]);
    const active = $("episodes").querySelector(".active");
    if (active) episodeButton(active, episode);
  }
  video.addEventListener("timeupdate", () => {
    if (selectedSource && video.readyState >= 1) {
      if (Math.abs(video.currentTime - lastPosition) > 0.05) clearStall();
      if (
        reconnectTimer !== null &&
        !video.seeking &&
        video.currentTime > reconnectPosition + 0.25
      ) {
        clearReconnect();
        report("playback", "reconnect-cancelled-progress");
        setStatus("playerStatus", "Воспроизведение: " + selectedSource.name);
      }
      lastPosition = video.currentTime;
      if (reconnectAttempt > 0 && reconnectTimer === null) {
        stableSample = stablePlaybackSample(stableSample, {
          wall: performance.now(),
          media: video.currentTime,
          rate: video.playbackRate,
          playing: !video.paused && !video.seeking && video.readyState >= 3,
        });
        if (stableSample?.seconds >= 12) {
          reconnectAttempt = 0;
          stableSample = null;
          report("playback", "reconnect-budget-restored");
        }
      }
      if (video.videoWidth > 0 && video.readyState >= 2)
        playbackEvidence.decoded = true;
      if (
        !video.paused &&
        video.readyState >= 2 &&
        video.webkitAudioDecodedByteCount > 0
      )
        playbackEvidence.audioDecoded = true;
      if (
        !video.paused &&
        video.videoWidth > 0 &&
        video.currentTime > 0.5 &&
        !playbackEvidence.progress
      ) {
        playbackEvidence.progress = true;
        report("playback", "video-progress");
      }
    }
    saveProgress();
  });
  video.addEventListener("playing", () => {
    if (selectedSource) {
      clearStall();
      playIntent = true;
      if (reconnectTimer !== null) return;
      if (diagnosticsLog.at(-1)?.code !== "playing")
        report("playback", "playing");
      setStatus("playerStatus", "Воспроизведение: " + selectedSource.name);
    }
  });
  video.addEventListener("waiting", () => {
    if (selectedSource && !video.paused) {
      if (reconnectTimer === null) setStatus("playerStatus", "Буферизация…");
      watchStall();
    }
  });
  video.addEventListener("pause", () => {
    if (
      video.paused &&
      !video.error &&
      !pendingMetadata &&
      video.readyState >= 1
    ) {
      playIntent = false;
      clearReconnect();
    }
    saveProgress(true);
  });
  video.addEventListener("error", () => {
    if (selectedSource && video.error) {
      if (video.error.code === 2 && scheduleReconnect("network")) return;
      failPlayback(
        "media-error-" + video.error.code,
        "Видео не загрузилось. Код " +
          video.error.code +
          ". Повторите подключение или выберите другой источник.",
      );
    }
  });
  video.addEventListener("play", () => {
    if (selectedSource) {
      playIntent = true;
      if (video.readyState < 3) watchStall();
    }
  });
  video.addEventListener("stalled", watchStall);
  video.addEventListener("seeking", () => {
    clearStall();
    // A seek changes the retry target, but does not prove playback recovered.
    if (reconnectTimer !== null) reconnectPosition = resumePosition();
  });
  video.addEventListener("ended", clearReconnect);
  video.addEventListener("seeked", () => saveProgress(true));
  window.addEventListener("pagehide", () => {
    clearReconnect();
    saveProgress(true);
  });
  $("resume").onclick = () => {
    let h = savedPosition(episode, selectedSource);
    if (!h) {
      setStatus(
        "playerStatus",
        "Для выбранного источника нет сохранённой позиции.",
      );
      return;
    }
    if (
      episodeState(episode).watched &&
      Number.isFinite(video.duration) &&
      h.time >= video.duration - 1
    ) {
      video.currentTime = 0;
      video.play().catch(() => {});
      return;
    }
    let t = h.time;
    if (pendingMetadata || video.readyState < 1) {
      lastPosition = t;
      playIntent = true;
      waitForMetadata(t);
    } else {
      video.currentTime = Math.min(
        t,
        Number.isFinite(video.duration) ? Math.max(0, video.duration - 1) : t,
      );
      video.play().catch(() => {});
    }
  };
  $("dub").onchange = () => {
    triedSources.clear();
    saveProgress(true);
    let s = activeSources().find((x) => x.id === $("dub").value);
    if (s) {
      rememberPref("studio", s.edition || s.studio || s.name);
      let t = switchPosition({
          oldSource: selectedSource,
          newSource: s,
          currentTime: resumePosition(),
          saved: savedPosition(episode, s)?.time,
          watched: episodeState(episode).watched,
          carry: nextPrefs(settings).carryPosition,
        }),
        playing = !video.paused;
      startSource(s, 0, t, playing);
    }
  };
  $("quality").onchange = () => {
    let value = Number($("quality").value);
    let height = selectedSource?.variants?.length
      ? value
      : dash
        ? (dash.getRepresentationsByType("video") || [])[value]?.height
        : hls?.levels?.[value]?.height;
    if (value === -1 || Number.isFinite(height))
      rememberPref("quality", value === -1 ? 0 : height);
    if (selectedSource?.variants?.length) {
      let t = resumePosition(),
        playing = !video.paused;
      saveProgress(true);
      startSource(selectedSource, value === -1 ? 0 : value, t, playing);
    } else if (dash) {
      try {
        dash.updateSettings({
          streaming: { abr: { autoSwitchBitrate: { video: value === -1 } } },
        });
        if (value >= 0) dash.setRepresentationForTypeByIndex("video", value);
      } catch {
        setStatus("playerStatus", "Не удалось выбрать качество DASH.", true);
      }
    } else if (hls) {
      hls.autoLevelCapping =
        value === -1 ? hlsCapIndex(hls.levels, nextPrefs(settings).cap) : -1;
      hls.currentLevel = value;
    }
  };
  function applyAudio() {
    if (dash) {
      let t = dash.getTracksFor("audio")[Number($("audio").value)];
      if (t) dash.setCurrentTrack(t);
    } else if (hls && Number($("audio").value) >= 0)
      hls.audioTrack = Number($("audio").value);
    else if (!hls && !dash && video.audioTracks) {
      const n = Number($("audio").value);
      if (video.audioTracks[n]) {
        video.audioTracks[n].enabled = true;
        for (let i = 0; i < video.audioTracks.length; i++)
          if (i !== n && video.audioTracks[i].enabled)
            video.audioTracks[i].enabled = false;
      }
    }
  }
  $("audio").onchange = () => {
    rememberPref(
      "voiceTrack",
      voiceStudio($("audio").selectedOptions[0]?.textContent),
    );
    applyAudio();
    showVoiceTracks();
  };
  video.addEventListener("loadedmetadata", () => {
    if (hls || dash || !(video.audioTracks?.length > 1)) return;
    const audio = $("audio");
    audio.replaceChildren();
    audio.disabled = false;
    for (let i = 0; i < video.audioTracks.length; i++) {
      const t = video.audioTracks[i];
      option(audio, String(i), audioTitle(t, i));
      if (t.enabled) audio.value = String(i);
    }
    showVoiceTracks(true);
  });
  $("speed").onchange = () => {
    video.playbackRate = Number($("speed").value);
    rememberPref("speed", video.playbackRate);
  };
  function add() {
    if (current.demo) return;
    $("sourceAlert").hidden = true;
    $("sourceForm").reset();
    $("sourceDialog").showModal();
  }
  $("addOverlay").onclick = add;
  $("addSource").onclick = add;
  $("cancelSource").onclick = () => $("sourceDialog").close();
  $("sourceForm").onsubmit = (e) => {
    e.preventDefault();
    if (feedCommitPending) {
      alert("Дождитесь сохранения каталога");
      return;
    }
    let u;
    try {
      u = new URL($("sourceUrl").value);
      if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
        throw Error();
    } catch {
      $("sourceAlert").hidden = false;
      setStatus(
        "sourceAlert",
        "Укажите адрес HTTP или HTTPS без логина и пароля.",
        true,
      );
      return;
    }
    let s = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: $("sourceName").value.trim(),
      url: u.href,
      type: $("sourceType").value,
    };
    if (!s.name) {
      $("sourceAlert").hidden = false;
      setStatus("sourceAlert", "Введите название озвучки.", true);
      return;
    }
    (sources[key()] ??= []).push(s);
    put("sources", sources);
    $("sourceDialog").close();
    renderEpisodes();
    loadSources(s.id);
  };
  $("removeSource").onclick = () => {
    if (feedCommitPending) {
      alert("Дождитесь сохранения каталога");
      return;
    }
    if (!selectedSource || current.demo || selectedSource.managed) return;
    if (!confirm("Удалить выбранный источник?")) return;
    for (const id of ids()) {
      let k = id + ":" + episode;
      if (sources[k])
        sources[k] = sources[k].filter((s) => s.id !== selectedSource.id);
    }
    put("sources", sources);
    loadSources();
  };
  $("prevEp").onclick = () => stepEpisode(-1);
  $("nextEp").onclick = () => stepEpisode(1);
  $("back").onclick = () => changeView(backView, backSearch, true);
  $("searchForm").onsubmit = (e) => {
    e.preventDefault();
    emit("query", $("search").value);
    if (view === "detail") return changeView("catalog", $("search").value);
    page = 1;
    loadCatalog();
    window.scrollTo(0, 0);
  };
  document
    .querySelectorAll("[data-view]")
    .forEach((b) => (b.onclick = () => changeView(b.dataset.view)));
  $("categoriesOpen").onclick = () =>
    setCategories($("categoriesPanel").hidden);
  $("categoriesClose").onclick = () => {
    setCategories(false);
    $("categoriesOpen").focus();
  };
  document.querySelectorAll("[data-genre]").forEach(
    (b) =>
      (b.onclick = () => {
        const k = b.dataset.genre;
        if (!k) clearGenres();
        else {
          let selected =
              $("genreMode").value === "exclude"
                ? excludedGenres
                : includedGenres,
            other =
              selected === includedGenres ? excludedGenres : includedGenres;
          if (selected.has(k)) selected.delete(k);
          else {
            other.delete(k);
            selected.add(k);
          }
          syncGenres();
        }
        page = 1;
        loadCatalog();
      }),
  );
  document.querySelectorAll("[data-release-state]").forEach(
    (b) =>
      (b.onclick = () => {
        $("state").value = b.dataset.releaseState;
        page = 1;
        loadCatalog();
      }),
  );
  $("resetFilters").onclick = () => {
    emit("reset");
    clearGenres();
    for (const id of ["search", "kind", "state", "year", "studioPage"])
      $(id).value = "";
    delete $("studioPage").dataset.pending;
    $("provider").value = "all";
    syncProvider();
    setCategories(false);
    $("sort").value = "popularity";
    page = 1;
    loadCatalog();
  };
  for (let id of ["sort", "kind", "state", "year"])
    $(id).onchange = () => {
      page = 1;
      loadCatalog();
    };
  $("genre").onchange = () => {
    const k = $("genre").value;
    clearGenres();
    if (k) includedGenres.add(k);
    syncGenres();
    page = 1;
    loadCatalog();
  };
  function turnPage(delta) {
    page += delta;
    loadCatalog();
    window.scrollTo(0, 0);
  }
  $("prev").onclick = () => {
    if (page > 1) {
      turnPage(-1);
    }
  };
  $("next").onclick = () => {
    if (hasMore) {
      turnPage(1);
    }
  };
  $("browse").onclick = () =>
    $("catalogHeading").scrollIntoView({
      behavior: appearancePrefs(settings).reduceMotion ? "auto" : "smooth",
    });
  $("offlineDemo").onclick = () => {
    sources["demo:1"] = [
      {
        id: "demo-local",
        name: "Офлайн-тест · цветные полосы и звук",
        url: "./test-video.webm",
        type: "file",
        opening: { start: 0, stop: 1 },
        ending: { start: 3, stop: 4 },
      },
    ];
    openAnime({
      id: "demo",
      russian: "Проверка видео без интернета",
      name: "Синтетический тест · 5 секунд",
      episodes: 1,
      demo: true,
      image: {},
    });
  };
  $("offlineAudio").onclick = () => {
    sources["demo:1"] = [
      {
        id: "demo-audio",
        name: "MKV · два тестовых сигнала",
        url: "./audio-test.mkv",
        type: "file",
      },
    ];
    openAnime({
      id: "demo",
      russian: "Проверка аудиодорожек MKV",
      name: "Тестовые сигналы · 440 и 880 Гц · 10 секунд",
      episodes: 1,
      demo: true,
      image: {},
    });
  };
  $("offlineHls").onclick = () => {
    sources["demo:1"] = [
      {
        id: "demo-local-hls",
        name: "Офлайн HLS · 180p / 270p",
        url: "./hls-test/master.m3u8",
        type: "hls",
      },
    ];
    openAnime({
      id: "demo",
      russian: "Проверка HLS без интернета",
      name: "Синтетический тест · H.264 / AAC · 5 секунд",
      episodes: 1,
      demo: true,
      image: {},
    });
  };
  $("demoOpen").onclick = () => {
    sources["demo:1"] = [
      {
        id: "demo-hls",
        name: "Тестовый HLS (не аниме)",
        url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
        type: "hls",
      },
    ];
    openAnime({
      id: "demo",
      russian: "Тест видеоплеера",
      name: "Big Buck Bunny — тестовый поток",
      episodes: 1,
      demo: true,
      image: {},
    });
  };
  function applySettings() {
    document.body.dataset.theme = settings.theme || "dark";
    for (const id of ["theme", "preferredDub", "preferredQuality"])
      $(id).value =
        settings[id] || { theme: "dark", preferredQuality: "0" }[id] || "";
    for (const id of [
      "autoNext",
      "autoPlay",
      "autoReserve",
      "autoSkip",
      "autoReconnect",
    ])
      $(id).checked =
        id === "autoReconnect" ? settings[id] !== false : !!settings[id];
  }
  applySettings();
  $("settingsOpen").onclick = () => {
    $("settingsStatus").textContent = "";
    $("settings").showModal();
    $("settings").scrollTop = 0;
  };
  for (const id of [
    "theme",
    "preferredDub",
    "preferredQuality",
    "autoNext",
    "autoPlay",
    "autoReserve",
    "autoSkip",
    "autoReconnect",
  ])
    $(id).onchange = () => {
      settings[id] = $(id).type === "checkbox" ? $(id).checked : $(id).value;
      if (id === "autoReconnect" && !settings[id]) clearReconnect();
      put("settings", settings);
      applySettings();
    };
  $("libraryFilter").onchange =
    $("librarySort").onchange =
    $("smartCollection").onchange =
    $("historyPeriod").onchange =
    $("historyProgress").onchange =
      () => loadCatalog();
  $("popular").onclick = () => {
    clearGenres();
    $("sort").value = "popularity";
    $("state").value = "";
    changeView("catalog");
  };
  $("ongoing").onclick = () => {
    clearGenres();
    $("state").value = "ongoing";
    changeView("catalog");
  };
  $("subs").onchange = () => {
    if (dash) {
      try {
        dash.setTextTrack(Number($("subs").value));
      } catch {}
    } else if (hls) {
      hls.subtitleTrack = Number($("subs").value);
      hls.subtitleDisplay = hls.subtitleTrack >= 0;
    }
  };
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if ($("playerStage").requestFullscreen)
        await $("playerStage").requestFullscreen();
      else if (video.requestFullscreen) await video.requestFullscreen();
      else throw Error("FULLSCREEN_UNAVAILABLE");
    } catch {
      setStatus(
        "playerStatus",
        "Не удалось открыть полноэкранный режим. F11 разворачивает окно, Esc выходит из режима видео.",
        true,
      );
    }
  }
  $("fullscreenToggle").onclick = () => void toggleFullscreen();
  document.addEventListener("fullscreenchange", () => {
    $("fullscreenToggle").textContent = document.fullscreenElement
      ? "⛶ Выйти из полного экрана"
      : "⛶ На весь экран";
  });
  $("pip").onclick = () => void togglePictureInPicture();
  video.addEventListener("ended", () => {
    if (sessionKey && current && !current.demo && selectedSource) {
      saveProgress(true);
      setWatched(true);
    }
    if (
      settings.autoNext &&
      current &&
      !current.demo &&
      sessionKey === key() &&
      selectedSource
    ) {
      const ordinals = isRemote(current)
        ? episodeList().map((e) => e.ordinal)
        : [episode + 1].filter((n) => n <= count());
      const next = nextPlayableEpisode(
        ordinals,
        episode,
        (n) =>
          sourcesForEpisode(
            sources,
            ids(),
            n,
            remoteEpisodes.find((e) => e.ordinal === n)?.sources || [],
          ).length > 0,
      );
      if (next !== null) emit("advance", next);
      else
        setStatus(
          "playerStatus",
          "Серия завершена. Следующий доступный видеопоток не найден.",
        );
    }
  });
  function syncAwake(on) {
    try {
      Promise.resolve(window.anikai?.awake?.(on)).catch(() => {});
    } catch {}
  }
  video.addEventListener("playing", () => syncAwake(true));
  for (const event of ["pause", "ended", "error", "emptied"])
    video.addEventListener(event, () => syncAwake(false));
  for (const event of [
    "pause",
    "ended",
    "error",
    "emptied",
    "seeking",
    "waiting",
    "ratechange",
  ])
    video.addEventListener(event, () => {
      stableSample = null;
    });
  window.addEventListener("pagehide", () => syncAwake(false));
  document.addEventListener("keydown", (e) => {
    if (
      view !== "detail" ||
      document.querySelector("dialog[open]") ||
      /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) ||
      e.target.isContentEditable ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey
    )
      return;
    const hotkeys = normalizeHotkeys(settings.hotkeys);
    let action = Object.keys(defaultHotkeys).find((a) => hotkeys[a] === e.code);
    if (
      !action ||
      (e.target.tagName === "BUTTON" && e.code === "Space") ||
      (e.repeat && ["play", "fullscreen", "mute", "next"].includes(action))
    )
      return;
    e.preventDefault();
    if (action === "play" && selectedSource)
      video.paused ? video.play().catch(() => {}) : video.pause();
    if (action === "fullscreen") void toggleFullscreen();
    if (action === "mute") video.muted = !video.muted;
    if (action === "back" && Number.isFinite(video.duration))
      video.currentTime = Math.max(0, video.currentTime - 10);
    if (action === "forward" && Number.isFinite(video.duration))
      video.currentTime = Math.min(video.duration, video.currentTime + 10);
    if (action === "volumeUp") video.volume = Math.min(1, video.volume + 0.1);
    if (action === "volumeDown") video.volume = Math.max(0, video.volume - 0.1);
    if (action === "next") stepEpisode(1);
  });
  const voiceLibrary = setupVoiceLibrary({
    $,
    api: window.anikai,
    state: () => ({
      current: view === "detail" ? current : null,
      revision: detailRequest,
      episode,
      movie: singleMovie(),
      sources,
      blocked: restoring || blocked || feedCommitPending,
    }),
    refresh(first) {
      put("sources", sources);
      if (first && !activeSources().length) episode = first;
      refreshCurrentSources();
    },
  });
  $("localVideo").onclick = async () => {
    if (current?.demo) return;
    if (!window.anikai) {
      setStatus(
        "playerStatus",
        "Локальные файлы доступны в десктопной сборке.",
        true,
      );
      return;
    }
    try {
      let target = key(),
        f = await window.anikai.pickVideo();
      if (!f) return;
      if (feedCommitPending || view !== "detail" || key() !== target)
        throw Error(
          "Тайтл изменился или сохраняется каталог; повторите добавление",
        );
      const existing = activeSources().find(
        (source) => source.type === "file" && source.url === f.url,
      );
      if (existing) {
        if (selectedSource?.id !== existing.id) {
          $("dub").value = existing.id;
          $("dub").dispatchEvent(new Event("change"));
        }
        return;
      }
      let s = {
        id: crypto.randomUUID(),
        name: f.name,
        studio: voiceStudio(f.name),
        url: f.url,
        type: "file",
      };
      (sources[key()] ??= []).push(s);
      put("sources", sources);
      renderEpisodes();
      loadSources(s.id);
    } catch (e) {
      setStatus("playerStatus", String(e), true);
    }
  };
  function portableSource(source) {
    function web(url) {
      try {
        const u = new URL(url);
        return (
          ["https:", "http:"].includes(u.protocol) && !u.username && !u.password
        );
      } catch {
        return false;
      }
    }
    return (
      !!source &&
      typeof source.id === "string" &&
      typeof source.name === "string" &&
      web(source.url) &&
      (source.variants === undefined ||
        (Array.isArray(source.variants) &&
          source.variants.every(
            (v) =>
              Number.isSafeInteger(v?.height) && v.height > 0 && web(v.url),
          )))
    );
  }
  $("exportData").onclick = () => {
    let portableSources = Object.fromEntries(
      Object.entries(sources)
        .filter(([k]) => k !== "demo:1")
        .map(([k, v]) => [k, v.filter(portableSource)]),
    );
    let data = {
      version: 1,
      favorites,
      history,
      sources: portableSources,
      library,
      settings,
    };
    const file = new Blob([JSON.stringify(data)], { type: "application/json" });
    if (file.size > 52000000)
      return setStatus("settingsStatus", "Размер копии превышает 52 МБ.", true);
    let u = URL.createObjectURL(file);
    let a = el("a");
    a.href = u;
    a.download = "anikai-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };
  $("importData").onclick = () => $("importFile").click();
  $("importFile").onchange = async () => {
    try {
      let f = $("importFile").files[0];
      if (!f) return;
      if (f.size > 52000000) throw Error("Файл слишком большой");
      let d = JSON.parse(await f.text());
      const keys = ["favorites", "history", "sources", "library", "settings"];
      if (d?.version !== 1 || !keys.some((k) => Object.hasOwn(d, k)))
        throw Error("Неизвестный формат");
      for (const k of keys) {
        if (!Object.hasOwn(d, k)) continue;
        if (!d[k] || typeof d[k] !== "object" || Array.isArray(d[k]))
          throw Error("Повреждён раздел «" + k + "»");
        if (
          k === "sources" &&
          Object.values(d[k]).some(
            (list) => !Array.isArray(list) || !list.every(portableSource),
          )
        )
          throw Error("В копии есть локальные или недопустимые источники.");
      }
      if (!confirm("Заменить данные медиатеки из файла?")) return;
      if (feedCommitPending) throw Error("Дождитесь сохранения каталога");
      if (blocked) throw Error("Медиатека недоступна");
      if (window.anikai?.restoreLibrary) {
        video.pause();
        saveProgress(true);
        restoring = true;
        await window.anikai.restoreLibrary(d);
      } else if (window.anikai) {
        throw Error("Для безопасного восстановления обновите приложение.");
      } else {
        const previous = new Map();
        try {
          for (const k of keys.filter((k) => Object.hasOwn(d, k))) {
            const key = "anikai." + k;
            previous.set(key, localStorage.getItem(key));
            localStorage.setItem(key, JSON.stringify(d[k]));
          }
        } catch (error) {
          for (const [key, val] of [...previous].reverse()) {
            if (val === null) localStorage.removeItem(key);
            else localStorage.setItem(key, val);
          }
          throw error;
        }
      }
      location.reload();
    } catch (e) {
      restoring = false;
      setStatus("settingsStatus", "Ошибка импорта: " + e.message, true);
      $("settingsStatus").scrollIntoView({ block: "nearest" });
    } finally {
      $("importFile").value = "";
    }
  };
  $("recoveryRefresh").onclick = async () => {
    const panel = $("recoveryPanel"),
      rows = $("recoveryRows");
    panel.hidden = false;
    rows.replaceChildren();
    try {
      if (blocked || !window.anikai?.recoveryPoints)
        throw Error("Требуется desktop-сборка");
      const points = await window.anikai.recoveryPoints();
      if (!points.length) {
        rows.textContent = "Точек пока нет. Они создаются при импорте.";
        return;
      }
      for (const point of points) {
        const b = el(
          "button",
          "",
          new Date(point.created).toLocaleString("ru-RU"),
        );
        b.type = "button";
        b.onclick = async () => {
          if (
            restoring ||
            !confirm(
              "Восстановить медиатеку на " +
                b.textContent +
                "? Текущее состояние будет сохранено.",
            )
          )
            return;
          if (feedCommitPending) {
            setStatus("settingsStatus", "Дождитесь сохранения каталога", true);
            return;
          }
          video.pause();
          saveProgress(true);
          restoring = true;
          try {
            await window.anikai.restorePoint(point.id);
            location.reload();
          } catch (e) {
            restoring = false;
            setStatus(
              "settingsStatus",
              "Ошибка восстановления: " + e.message,
              true,
            );
          }
        };
        rows.append(b);
      }
    } catch (e) {
      rows.textContent = e.message;
    }
  };
  $("clearHistory").onclick = () => {
    if (confirm("Очистить историю просмотров?")) {
      history = {};
      put("history", history);
      if (view === "detail") renderEpisodes();
      else if (view === "catalog") updateHomeVisibility();
      else loadCatalog();
      $("settingsStatus").textContent = "История очищена";
    }
  };
  setupPlayerChrome();
  setupExtended();
  const ctx = {
    $,
    el,
    title,
    cover,
    info,
    openAnime,
    changeView,
    loadCatalog,
    video,
    put,
    emit,
    seed,
    titleMatches,
    recommend,
    studioNames,
    relationGroups,
    traceSeasonChain,
    chooseEpisode,
    stepEpisode,
    saveProgress,
    transfer: async (action, pass) => {
      if (blocked || restoring || feedCommitPending)
        throw Error("Дождитесь сохранения медиатеки.");
      video.pause();
      saveProgress(true);
      await put("settings", settings);
      if (failedWrites.size)
        throw Error("Не удалось сохранить данные профиля.");
      restoring = true;
      try {
        const result = await window.anikai.cloud(action, pass);
        if (result?.restored) location.reload();
        else restoring = false;
        return result;
      } catch (e) {
        restoring = false;
        throw e;
      }
    },
    stopVideo,
    restorePlayer: () => {
      view = "detail";
      $("detailView").hidden = false;
      $("catalogView").hidden = true;
      $("playerStage").scrollIntoView({ block: "center" });
    },
    sourcesForEpisode,
    episodeList,
    activeSources,
    loadSources,
    refreshCurrentSources,
    ids,
    count,
    historyRow,
    setStatus,
    api: window.anikai,
    save: () => put("settings", settings),
    state: () => ({
      favorites,
      settings,
      history,
      sources,
      library,
      episode,
      selectedSource,
      current,
      view,
      page,
      remoteEpisodes,
      hasMore,
    }),
    pool: () => [
      ...new Map(
        [
          ...seed,
          ...candidatePool.values(),
          ...Object.values(favorites),
          ...Object.values(library).map((r) => r?.anime),
          ...Object.values(history).map((r) => r?.anime),
        ]
          .filter((a) => a?.id)
          .map((a) => [String(a.id), a]),
      ).values(),
    ],
    button: (label, click, cls) => {
      let b = el("button", cls, label);
      b.type = "button";
      b.onclick = click;
      return b;
    },
    dialog: (id, heading) => {
      const d = el("dialog", "studio-dialog");
      d.id = id;
      const h = el("div", "studio-head");
      h.append(
        el("h2", "", heading),
        ctx.button("Закрыть", () => d.close()),
      );
      const content = el("div", "studio-content");
      d.append(h, content);
      d.addEventListener("click", (e) => {
        if (e.target === d) {
          const r = d.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            d.close();
        }
      });
      document.body.append(d);
      return { d, content };
    },
    notice: (msg) => {
      const b = $("flash");
      b.textContent = msg;
      b.hidden = false;
      clearTimeout(b.timer);
      b.timer = setTimeout(() => (b.hidden = true), 4200);
    },
  };
  extensions.push(setupDiscovery(ctx));
  extensions.push(setupCinema(ctx));
  extensions.push(setupSearch(ctx));
  extensions.push(setupProfiles(ctx));
  extensions.push(setupDownloads(ctx));
  extensions.push(setupSystem(ctx));
  extensions.push(setupAlerts(ctx));
  // Temporary room choices must not overwrite the host's preferred studio.
  ctx.roomTrack = (index) => {
    const audio = $("audio");
    if (audio.disabled || !Number.isInteger(index) || !audio.options[index])
      return;
    audio.selectedIndex = index;
    applyAudio();
    showVoiceTracks();
  };
  ctx.voiceStudio = voiceStudio;
  ctx.directHost = directHost;
  ctx.pairTools = pairTools;
  ctx.liveHost = liveHost;
  extensions.push(setupConnect(ctx));
  // feature extensions
  emit("ready");
  loadCatalog();

  // Player 2.0: the original HTML video remains the playback engine. Controls use its real state.
  function setupPlayerChrome() {
    const stage = $("playerStage"),
      screen = $("playerScreen"),
      chrome = $("playerChrome"),
      seek = $("playerSeek"),
      volume = $("playerVolume"),
      panel = $("playerOptionsPanel");
    let timer = 0,
      dragging = false,
      optionsOpen = false;
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const hasDuration = () =>
      Number.isFinite(video.duration) && video.duration > 0;
    const time = formatMediaTime;
    function canNext() {
      if (!current || current.demo) return false;
      return isRemote(current)
        ? episodeList().some((e) => e.ordinal > episode)
        : episode < count();
    }
    function sync() {
      chrome.hidden = !selectedSource;
      seek.disabled = !hasDuration();
      if (!dragging)
        seek.value = hasDuration()
          ? String(
              Math.round(
                clamp(video.currentTime / video.duration, 0, 1) * 1000,
              ),
            )
          : "0";
      let end = 0;
      if (hasDuration())
        try {
          for (let i = 0; i < video.buffered.length; i++)
            if (
              video.buffered.start(i) <= video.currentTime &&
              video.buffered.end(i) >= video.currentTime
            ) {
              end = video.buffered.end(i);
              break;
            }
        } catch {}
      $("playerBuffered").style.width =
        (hasDuration() ? clamp((end / video.duration) * 100, 0, 100) : 0) + "%";
      seek.style.setProperty("--played", Number(seek.value) / 10 + "%");
      $("playerTime").textContent =
        time(
          dragging && hasDuration()
            ? (Number(seek.value) / 1000) * video.duration
            : video.currentTime,
        ) +
        " / " +
        time(video.duration);
      $("playerPlay").textContent = video.paused ? "▶" : "❚❚";
      $("playerPlay").setAttribute(
        "aria-label",
        video.paused ? "Воспроизвести" : "Пауза",
      );
      volume.value = String(video.muted ? 0 : video.volume);
      $("playerMute").textContent =
        video.muted || video.volume === 0 ? "🔇" : "🔊";
      $("playerMute").setAttribute(
        "aria-label",
        video.muted ? "Включить звук" : "Выключить звук",
      );
      $("playerTitle").textContent = current
        ? title(current) +
          (current.demo || singleMovie() ? "" : " · Серия " + episode)
        : "";
      $("playerResolution").textContent = video.videoHeight
        ? video.videoHeight + "p · " + video.playbackRate + "×"
        : "";
      const ahead = bufferedAhead(video.buffered, video.currentTime);
      $("playerBufferInfo").textContent = hasDuration()
        ? "Буфер " + Math.floor(ahead) + " с"
        : "";
      $("playerBack10").disabled = $("playerForward10").disabled =
        !hasDuration();
      updateRecovery();
      $("playerSkip").hidden = $("skipSegment").hidden;
      $("playerSkip").textContent = $("skipSegment").textContent;
      $("playerNext").disabled = !canNext();
      syncPictureInPicture();
      $("playerFull").setAttribute(
        "aria-label",
        document.fullscreenElement
          ? "Выйти из полного экрана"
          : "На весь экран",
      );
    }
    function show() {
      stage.classList.remove("chrome-hidden");
      clearTimeout(timer);
      if (!video.paused && !optionsOpen && !dragging)
        timer = setTimeout(() => {
          if (
            !video.paused &&
            !optionsOpen &&
            !dragging &&
            !chrome.matches(":hover") &&
            !chrome.querySelector(":focus-visible")
          )
            stage.classList.add("chrome-hidden");
        }, 3000);
    }
    function setOptions(open) {
      optionsOpen = open;
      stage.classList.toggle("options-open", open);
      $("playerOptions").setAttribute("aria-expanded", String(open));
      show();
    }
    function togglePlay() {
      if (!selectedSource) return;
      if (reconnectTimer !== null) {
        clearReconnect();
        playIntent = false;
        video.pause();
        setStatus(
          "playerStatus",
          "Повторное подключение отменено. Нажмите «Повторить подключение».",
        );
        show();
        return;
      }
      if (video.paused)
        video
          .play()
          .catch(() =>
            setStatus(
              "playerStatus",
              "Не удалось начать воспроизведение.",
              true,
            ),
          );
      else video.pause();
      show();
    }
    function jump(delta) {
      const t = seekBy(video.currentTime, video.duration, delta);
      if (t !== null) {
        video.currentTime = t;
        sync();
        show();
      }
    }
    $("playerBack10").onclick = () => jump(-10);
    $("playerForward10").onclick = () => jump(10);
    $("playerPlay").onclick = togglePlay;
    video.addEventListener("click", togglePlay);
    video.addEventListener("dblclick", () => void toggleFullscreen());
    $("playerMute").onclick = () => {
      if (video.volume === 0) {
        video.volume = 0.5;
        video.muted = false;
      } else video.muted = !video.muted;
      show();
    };
    volume.addEventListener("input", () => {
      video.volume = Number(volume.value);
      video.muted = false;
      show();
    });
    seek.addEventListener("input", () => {
      if (!hasDuration()) return;
      dragging = true;
      sync();
      show();
    });
    function commitSeek() {
      if (dragging && hasDuration()) {
        video.currentTime = clamp(
          (Number(seek.value) / 1000) * video.duration,
          0,
          video.duration,
        );
      }
      dragging = false;
      sync();
      show();
    }
    seek.addEventListener("change", commitSeek);
    seek.addEventListener("blur", commitSeek);
    seek.addEventListener("pointercancel", () => {
      dragging = false;
      sync();
      show();
    });
    $("playerFull").onclick = () => void toggleFullscreen();
    $("playerPip").onclick = () => void togglePictureInPicture();
    $("playerNext").onclick = () => {
      if (canNext()) stepEpisode(1, true);
    };
    $("playerSkip").onclick = () => $("skipSegment").click();
    $("playerOptions").onclick = () => {
      if (document.fullscreenElement === stage) setOptions(!optionsOpen);
      else {
        panel.scrollIntoView({ block: "nearest" });
        $("dub").focus();
      }
    };
    const captions = captionPreferences({
      size: settings.captionSize,
      color: settings.captionColor,
      background: settings.captionBackground,
    });
    for (const [id, key] of [
      ["captionSize", "size"],
      ["captionColor", "color"],
      ["captionBackground", "background"],
    ]) {
      const field = $(id);
      field.value = captions[key];
      video.dataset[id] = captions[key];
      field.onchange = () => {
        settings[id] = field.value;
        video.dataset[id] = field.value;
        rememberPref(id, field.value);
        put("settings", settings);
      };
    }
    if (Number.isFinite(settings.playerVolume))
      video.volume = clamp(settings.playerVolume, 0, 1);
    if (typeof settings.playerMuted === "boolean")
      video.muted = settings.playerMuted;
    let volumeSave = 0;
    video.addEventListener("volumechange", () => {
      clearTimeout(volumeSave);
      volumeSave = setTimeout(() => {
        settings.playerVolume = video.volume;
        settings.playerMuted = video.muted;
        put("settings", settings);
      }, 250);
    });
    for (const name of [
      "loadedmetadata",
      "durationchange",
      "timeupdate",
      "progress",
      "play",
      "pause",
      "ended",
      "volumechange",
      "resize",
      "emptied",
      "error",
      "seeked",
      "ratechange",
      "enterpictureinpicture",
      "leavepictureinpicture",
    ])
      video.addEventListener(name, () => {
        if (name === "emptied") {
          dragging = false;
          setOptions(false);
        }
        sync();
        if (["play", "pause", "ended", "emptied", "error"].includes(name))
          show();
      });
    document.addEventListener("fullscreenchange", () => {
      setOptions(false);
      sync();
      show();
    });
    stage.addEventListener("pointermove", show);
    stage.addEventListener("pointerleave", show);
    stage.addEventListener("focusin", show);
    stage.addEventListener("keydown", show);
    new MutationObserver(sync).observe($("skipSegment"), {
      attributes: true,
      childList: true,
      subtree: true,
    });
    new MutationObserver(sync).observe($("overlay"), {
      attributes: true,
      attributeFilter: ["hidden"],
    });
    // Keep the native control as fallback if initialization throws before here.
    video.controls = false;
    sync();
  }

  let dashLoading = null;
  function loadDashLibrary() {
    if (window.dashjs?.MediaPlayer) return Promise.resolve(true);
    if (!dashLoading)
      dashLoading = new Promise((resolve) => {
        let script = document.createElement("script");
        try {
          script.src =
            window.__anikaiDashURL ??
            new URL("./dash.all.min.js", location.href).href;
        } catch {
          resolve(false);
          return;
        }
        script.onload = () => resolve(!!window.dashjs?.MediaPlayer);
        script.onerror = () => {
          script.remove();
          resolve(false);
        };
        document.head.append(script);
      }).finally(() => {
        dashLoading = null;
      });
    return dashLoading;
  }
  async function startDash(url, valid, source, requestedQuality = 0) {
    if (!window.MediaSource || !(await loadDashLibrary())) {
      if (!valid()) return;
      failPlayback(
        "dash-unavailable",
        "MPEG-DASH: библиотека dash.js отсутствует или MediaSource недоступен. Установите полную сборку либо выберите другой источник.",
      );
      return;
    }
    if (!valid()) return;
    try {
      const instance = window.dashjs.MediaPlayer().create(),
        events = window.dashjs.MediaPlayer.events;
      dash = instance;
      const active = () => valid() && dash === instance;
      const tracks = () => {
        if (!active()) return;
        try {
          let q = $("quality");
          q.replaceChildren();
          option(q, "-1", "Авто");
          let reps = instance.getRepresentationsByType("video") || [];
          reps.forEach((v, i) =>
            option(
              q,
              String(i),
              [
                v.height ? v.height + "p" : "Поток " + (i + 1),
                v.bandwidth ? Math.round(v.bandwidth / 1000) + " кбит/с" : "",
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          );
          q.disabled = reps.length < 2;
          let preferred = reps.findIndex(
            (x) => x.height === (requestedQuality || preferredHeight()),
          );
          if (preferred >= 0) {
            q.value = String(preferred);
            q.onchange();
          }
          let a = $("audio");
          a.replaceChildren();
          let audio = instance.getTracksFor("audio") || [];
          audio.forEach((v, i) => option(a, String(i), audioTitle(v, i)));
          if (!audio.length) option(a, "-1", "По умолчанию");
          a.disabled = audio.length < 2;
          let selected = instance.getCurrentTrackFor("audio");
          let ai = audio.findIndex(
            (t) =>
              t === selected || (selected?.id != null && t.id === selected.id),
          );
          if (ai >= 0) a.value = String(ai);
          showVoiceTracks(true);
          let sub = $("subs");
          sub.replaceChildren();
          option(sub, "-1", "Выкл.");
          let text = instance.getTracksFor("text") || [];
          text.forEach((v, i) =>
            option(sub, String(i), v.lang || "Субтитры " + (i + 1)),
          );
          sub.disabled = !text.length;
          instance.setTextTrack(-1);
        } catch {
          report("dash", "track-enumeration-failed");
        }
      };
      instance.on(events.STREAM_INITIALIZED, () => {
        if (active()) {
          playbackEvidence.manifest = true;
          tracks();
          setStatus(
            "playerStatus",
            "DASH: поток подготовлен. Нажмите ▶ для просмотра.",
          );
        }
      });
      if (events.FRAGMENT_LOADING_COMPLETED)
        instance.on(events.FRAGMENT_LOADING_COMPLETED, () => {
          if (active()) playbackEvidence.segment = true;
        });
      instance.on(events.ERROR, (event) => {
        if (!active()) return;
        const status = dashNetworkStatus(event);
        report("dash", "dash-error" + (status == null ? "" : "-" + status));
        if (status !== null && scheduleReconnect("network", status)) return;
        failPlayback(
          "dash-error",
          "Ошибка MPEG-DASH. Проверьте доступность и разрешение источника. DRM не поддерживается.",
        );
      });
      instance.initialize(
        video,
        source.id === "demo-local-dash"
          ? new URL(url, location.href).href
          : url,
        false,
      );
    } catch {
      failPlayback("dash-init", "Не удалось инициализировать MPEG-DASH.");
    }
  }
  $("offlineDash").onclick = () => {
    sources["demo:1"] = [
      {
        id: "demo-local-dash",
        name: "Офлайн DASH · 180p / 270p",
        url: "./dash-test/manifest.mpd",
        type: "dash",
      },
    ];
    openAnime({
      id: "demo",
      russian: "Проверка MPEG-DASH без интернета",
      name: "Синтетический тест · H.264 / AAC",
      episodes: 1,
      demo: true,
      image: {},
    });
  };
  let scheduleData = null,
    scheduleSeq = 0;
  function renderSchedule() {
    let box = $("scheduleRows");
    box.replaceChildren();
    if (!scheduleData) return;
    let list = calendarItems(scheduleData.items, {
      personal: $("scheduleFavorites").checked,
      period: $("schedulePeriod").value,
      favorites,
      library,
      links: settings.confirmedLinks,
    });
    let lastDay = "";
    for (const x of list) {
      let d = new Date(x.at),
        day = dayKey(d);
      if (day !== lastDay) {
        box.append(
          el(
            "h3",
            "schedule-day",
            d.toLocaleDateString("ru-RU", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }),
          ),
        );
        lastDay = day;
      }
      let b = el("button", "schedule-card");
      let poster = el("span", "schedule-poster", "АНИМЕ"),
        u = cover(x.anime);
      if (u) {
        let img = el("img");
        img.src = u;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.onerror = () => img.remove();
        poster.append(img);
      }
      let meta = el("span", "schedule-meta");
      meta.append(
        el("strong", "", title(x.anime)),
        el(
          "span",
          "sub",
          "Серия " +
            x.ordinal +
            " · " +
            d.toLocaleString("ru-RU", {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }),
        ),
      );
      const countdown = el("span", "schedule-countdown", countdownLabel(x.at));
      countdown.dataset.at = x.at;
      meta.append(countdown);
      if (
        sourceTitleIds(x.anime, settings.confirmedLinks).some(
          (id) => episodeRecord(history[id], x.ordinal).watched,
        )
      )
        meta.append(el("span", "sub", "✓ Просмотрено"));
      b.append(poster, meta);
      b.type = "button";
      b.onclick = () => {
        $("scheduleDialog").close();
        openAnime(x.anime);
      };
      box.append(b);
    }
    $("scheduleStatus").textContent =
      "Записей: " +
      list.length +
      " · обновлено " +
      new Date(scheduleData.updatedAt).toLocaleString("ru-RU") +
      (list.length ? "" : " · Нет подходящих записей.");
  }
  async function loadSchedule() {
    let n = ++scheduleSeq;
    $("scheduleRefresh").disabled = true;
    $("scheduleStatus").textContent = "Загрузка расписания…";
    try {
      if (!window.anikai?.calendar) throw Error("DESKTOP_REQUIRED");
      let r = await window.anikai.calendar();
      if (n !== scheduleSeq) return;
      scheduleData = r;
      renderSchedule();
    } catch {
      if (n !== scheduleSeq) return;
      $("scheduleStatus").textContent = scheduleData
        ? "Не удалось обновить. Показаны предыдущие данные."
        : "Расписание недоступно. Проверьте соединение или десктопную сборку.";
    } finally {
      if (n === scheduleSeq) $("scheduleRefresh").disabled = false;
    }
  }
  $("scheduleOpen").onclick = () => {
    $("scheduleDialog").showModal();
    void loadSchedule();
  };
  $("scheduleRefresh").onclick = () => void loadSchedule();
  $("scheduleFavorites").checked = !!settings.schedulePersonal;
  $("schedulePeriod").value = ["today", "week"].includes(
    settings.schedulePeriod,
  )
    ? settings.schedulePeriod
    : "all";
  $("scheduleFavorites").onchange = () => {
    settings.schedulePersonal = $("scheduleFavorites").checked;
    put("settings", settings);
    renderSchedule();
  };
  $("schedulePeriod").onchange = () => {
    settings.schedulePeriod = $("schedulePeriod").value;
    put("settings", settings);
    renderSchedule();
  };

  setupUpdates(ctx, appVersion);

  // v5.1: browse data, exact-ID imported provider catalogue, measured playback, and presentation.

  function updateHomeVisibility() {
    const home =
      view === "catalog" &&
      !$("search").value.trim() &&
      page === 1 &&
      !includedGenres.size &&
      !excludedGenres.size &&
      !$("kind").value &&
      !$("year").value &&
      !$("state").value;
    const prefs = appearancePrefs(settings);
    $("hero").hidden = !home || !prefs.banner;
    const rows = $("homeContinueRows");
    rows.replaceChildren();
    let items = home && prefs.resume ? resumeCards(history) : [];
    $("homeContinue").hidden = !items.length;
    emit("home", home);
    for (const row of items) {
      const a = row.anime,
        b = el("button", "continue-card");
      b.type = "button";
      b.setAttribute("aria-label", "Продолжить " + title(a));
      const poster = el("div", "continue-poster");
      const u = cover(a);
      if (u) {
        const img = el("img");
        img.src = u;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.onerror = () => img.remove();
        poster.append(img);
      }
      const text = el("div", "continue-copy");
      const sec = Math.floor(row.time);
      text.append(
        el("strong", "", title(a)),
        el(
          "span",
          "sub",
          (singleMovie(a) ? "Фильм" : "Серия " + row.episode) +
            " · " +
            Math.floor(sec / 60) +
            ":" +
            String(sec % 60).padStart(2, "0"),
        ),
      );
      b.append(poster, text);
      b.onclick = () => openAnime(a);
      rows.append(b);
    }
  }
  function renderFeatured(list) {
    if (view !== "catalog" || $("hero").hidden) return;
    const previous = featuredList[featuredIndex]?.id;
    const choices = list.filter((a) => a && cover(a));
    const curated = [...featuredDescriptions.keys()]
      .map((id) => choices.find((x) => x.id === id))
      .filter(Boolean);
    featuredList = [
      ...curated,
      ...choices.filter((a) => !featuredDescriptions.has(a.id)),
    ].slice(0, 5);
    featuredIndex = Math.max(
      0,
      featuredList.findIndex((a) => a.id === previous),
    );
    showFeatured();
  }
  function showFeatured() {
    const a = featuredList[featuredIndex];
    const hero = $("hero");
    $("heroArt").replaceChildren();
    hero.style.removeProperty("--feature");
    hero.classList.toggle("panorama", featuredDescriptions.has(a?.id));
    $("featuredActions").hidden = !a;
    $("heroMeta").hidden = !a;
    $("slideControls").hidden = featuredList.length < 2;
    $("browse").hidden = !!a;
    if (!a) {
      $("heroTitle").textContent = "Найдите своё аниме";
      $("heroKicker").textContent = "ANIKAI";
      $("heroCopy").textContent =
        "Выбирайте тайтлы в каталоге и сохраняйте их в медиатеку.";
      return;
    }
    const banner = featuredDescriptions.has(a.id);
    const image = banner ? "./art/" + a.id + "-banner.jpg" : cover(a);
    const art = el("img");
    art.alt = "";
    art.decoding = "async";
    art.fetchPriority = "high";
    art.onerror = () => {
      art.remove();
      hero.style.removeProperty("--feature");
    };
    art.src = image;
    if (!banner)
      hero.style.setProperty("--feature", "url(" + JSON.stringify(image) + ")");
    $("heroArt").append(art);
    emit("feature", a, art);
    $("heroTitle").textContent = title(a);
    $("heroTitle").title = title(a);
    $("heroTitle").classList.toggle("wide", title(a).length > 24);
    $("heroKicker").textContent = "В центре внимания";
    $("heroScore").hidden = !(Number(a.score) > 0);
    $("heroScore").querySelector("span").textContent = Number(a.score).toFixed(
      1,
    );
    $("heroFacts").textContent = info(a);
    $("heroCopy").textContent =
      featuredDescriptions.get(a.id) ||
      (Array.isArray(a.genres) ? a.genres : [])
        .map((g) => g?.russian || g?.name)
        .slice(0, 4)
        .join(" · ") ||
      (a.name !== title(a) ? a.name : "");
    $("featuredOpen").onclick = () => openAnime(a);
    paintFavorite($("featuredFav"), a);
    $("featuredFav").onclick = () => toggleFav(a);
    const dots = $("featuredDots");
    dots.replaceChildren(
      ...featuredList.map((item, index) => {
        const b = el("button");
        b.setAttribute("aria-label", title(item));
        b.setAttribute("aria-pressed", String(index === featuredIndex));
        b.onclick = () => {
          featuredIndex = index;
          showFeatured();
          dots.children[index].focus({ preventScroll: true });
        };
        return b;
      }),
    );
  }
  async function loadRelated(a, seq) {
    let panel = $("relatedPanel"),
      rows = $("relatedRows");
    panel.hidden = true;
    rows.replaceChildren();
    let id = Number.isSafeInteger(a.id) ? a.id : a.shikimoriId;
    if (a.demo || !Number.isSafeInteger(id) || !window.anikai?.related) return;
    panel.hidden = false;
    $("relatedStatus").textContent = "Получаем связи из Shikimori…";
    try {
      let groups = relationGroups(await window.anikai.related(id));
      if (seq !== detailRequest || view !== "detail") return;
      let main = el("div", "relation-group");
      main.append(
        el("h4", "", "Основная последовательность · по связям каталога"),
      );
      function append(box, items, label) {
        for (const row of items) {
          let b = el(
            "button",
            "",
            (label || row.relation) + " · " + title(row.anime),
          );
          b.onclick = () => openAnime(row.anime);
          box.append(b);
        }
      }
      append(main, groups.before, "До текущего");
      main.append(el("div", "relation-current", "Сейчас: " + title(a)));
      append(main, groups.after, "После текущего");
      rows.append(main);
      if (groups.before.length || groups.after.length) {
        const expand = el("button", "", "Проверить полную цепочку сезонов");
        expand.type = "button";
        expand.onclick = async () => {
          expand.disabled = true;
          expand.textContent = "Проверяем связи сезонов…";
          let result = await traceSeasonChain(
            a,
            groups,
            (id) => window.anikai.related(id),
            {
              verifyReciprocal: true,
              isCurrent: () => seq === detailRequest && view === "detail",
            },
          );
          if (seq !== detailRequest || view !== "detail") return;
          main.replaceChildren(
            el(
              "h4",
              "",
              "Последовательность по подтверждённым связям каталога",
            ),
          );
          append(
            main,
            result.before.map((anime) => ({ anime })),
            "До текущего",
          );
          main.append(el("div", "relation-current", "Сейчас: " + title(a)));
          append(
            main,
            result.after.map((anime) => ({ anime })),
            "После текущего",
          );
          main.append(
            el(
              "p",
              "sub",
              result.notes.length
                ? result.notes.join(" · ") +
                    " · Показана только однозначная часть."
                : "Цепочка завершена по доступным данным каталога. Это не редакторское подтверждение канона.",
            ),
          );
          expand.remove();
        };
        rows.append(expand);
      }
      if (groups.other.length) {
        let extra = el("details", "relation-group");
        extra.append(el("summary", "", "Другие связи (не основной порядок)"));
        append(extra, groups.other, "");
        rows.append(extra);
      }
      $("relatedStatus").textContent =
        "Прямые приквелы и сиквелы показаны отдельно от ответвлений, альтернатив и других связей. Каноничность и полный порядок франшизы требуют редакторской проверки.";
    } catch {
      if (seq === detailRequest)
        $("relatedStatus").textContent =
          "Связи недоступны. Проверьте подключение.";
    }
  }
  function formatWatch(seconds) {
    let mins = Math.floor((Number(seconds) || 0) / 60);
    return Math.floor(mins / 60) + " ч " + (mins % 60) + " мин";
  }
  function renderStats() {
    const box = $("achievements");
    box.replaceChildren();
    for (const a of profileAchievements(
      history,
      favorites,
      settings.watchStats,
    )) {
      const card = el(
        "div",
        "achievement" + (a.value >= a.target ? " unlocked" : ""),
      );
      card.append(
        el("strong", "", a.name),
        el("span", "sub", Math.min(a.value, a.target) + " / " + a.target),
      );
      const progress = el("progress");
      progress.max = a.target;
      progress.value = Math.min(a.value, a.target);
      card.append(progress);
      box.append(card);
    }
    let stat = settings.watchStats || {},
      activity = activitySummary(stat),
      summary = $("statsSummary");
    summary.replaceChildren();
    for (const [label, value] of [
      ["Время просмотра", formatWatch(stat.total)],
      ["Последние 7 дней", formatWatch(activity.week)],
      ["Последние 30 дней", formatWatch(activity.month)],
      ["Активных дней за месяц", activity.active],
      ["Тайтлов в истории", Object.keys(history).length],
      ["Избранное", Object.keys(favorites).length],
      ["В медиатеке", Object.keys(library).length],
    ]) {
      let b = el("div", "stat");
      b.append(el("span", "sub", label), el("strong", "", String(value)));
      summary.append(b);
    }
    for (const [id, values, label] of [
      ["statsGenres", stat.genres, "Жанры"],
      ["statsStudios", stat.studios, "Озвучки"],
    ]) {
      let box = $(id);
      box.replaceChildren(el("p", "sub", label));
      let top = Object.entries(values || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
      if (!top.length) box.append(el("p", "sub", "Пока нет данных"));
      for (const [name, seconds] of top)
        box.append(el("div", "stat-row", name + " · " + formatWatch(seconds)));
    }
    let days = $("activityGrid");
    days.replaceChildren();
    for (let i = 27; i >= 0; i--) {
      let d = new Date();
      d.setDate(d.getDate() - i);
      let k = dayKey(d),
        n = stat.days?.[k] || 0,
        b = el("div", "activity-day", String(d.getDate()));
      b.dataset.level = n >= 3600 ? "3" : n >= 600 ? "2" : n > 0 ? "1" : "0";
      b.title = k + " · " + formatWatch(n);
      b.setAttribute("aria-label", b.title);
      days.append(b);
    }
    let coll = $("collectionRows");
    coll.replaceChildren();
    for (const [id, c] of Object.entries(settings.collections)) {
      let row = el("div", "collection-row");
      let open = el(
        "button",
        "",
        c.name + " · " + Object.keys(c.items || {}).length,
      );
      open.type = "button";
      open.onclick = () => {
        let box = $("statsStatus");
        box.replaceChildren();
        for (const a of Object.values(c.items || {})) {
          let item = el("div", "smallbuttons");
          let b = el("button", "", title(a));
          b.type = "button";
          b.onclick = () => {
            $("statsDialog").close();
            openAnime(a);
          };
          let rem = el("button", "", "Убрать");
          rem.type = "button";
          rem.onclick = () => {
            delete c.items[a.id];
            put("settings", settings);
            renderStats();
            box.replaceChildren();
          };
          item.append(b, rem);
          box.append(item);
        }
      };
      let del = el("button", "", "Удалить");
      del.type = "button";
      del.onclick = () => {
        if (confirm("Удалить коллекцию, не удаляя аниме из медиатеки?")) {
          delete settings.collections[id];
          put("settings", settings);
          renderStats();
          if (view === "detail") renderDetailTop();
          $("statsStatus").textContent = "Коллекция удалена";
        }
      };
      row.append(open, del);
      coll.append(row);
    }
  }
  async function loadOfficial(a, seq) {
    let panel = $("officialPanel"),
      rows = $("officialRows");
    panel.hidden = true;
    rows.replaceChildren();
    let id = sourceTitleIds(a, settings.confirmedLinks || {})
      .map(Number)
      .find((n) => Number.isSafeInteger(n) && n > 0);
    if (a.demo || !id || !window.anikai?.externalLinks) return;
    panel.hidden = false;
    $("officialStatus").textContent = "Ищем официальные ссылки…";
    try {
      let links = await window.anikai.externalLinks(id);
      if (seq !== detailRequest || view !== "detail") return;
      for (const x of links) {
        let b = el("button", "", x.name + " ↗");
        b.onclick = () =>
          window.anikai.openOfficial(x.url).catch(() => {
            $("officialStatus").textContent = "Не удалось открыть ссылку";
          });
        rows.append(b);
      }
      $("officialStatus").textContent = links.length
        ? "Найдено ссылок: " + links.length
        : "В каталоге нет подходящих ссылок.";
    } catch {
      if (seq === detailRequest && view === "detail")
        $("officialStatus").textContent =
          "Поиск официальных ссылок сейчас недоступен.";
    }
  }
  function updateFeedList() {
    let list = $("feedList"),
      old = list.value;
    list.replaceChildren();
    option(list, "", "Выберите каталог");
    for (const [id, f] of Object.entries(settings.providerFeeds || {})) {
      if (!/^[a-f0-9]{64}$/.test(id) || typeof f?.url !== "string") continue;
      option(list, id, f.url);
    }
    if ([...list.options].some((o) => o.value === old)) list.value = old;
  }
  function refreshCurrentSources() {
    if (view !== "detail" || !current || current.demo) return;
    renderProviderOverview();
    resetSourceChecks();
    renderEpisodes();
    if (!selectedSource) {
      loadSources();
      return;
    }
    let d = $("dub"),
      playing = selectedSource;
    if (!activeSources().some((s) => s.id === playing.id)) {
      loadSources();
      return;
    }
    d.replaceChildren();
    activeSources().forEach((x) => option(d, x.id, x.name));
    d.value = playing.id;
    voiceLibrary.render(activeSources(), playing);
  }
  function resetSourceChecks() {
    sourceCheckRun++;
    sourceCheckOffset = 0;
    $("sourceCheckMore").hidden = true;
    $("sourceCheckRows").replaceChildren();
    $("sourceCheckRows").hidden = true;
    $("sourceAlternatives").replaceChildren();
    $("sourceAlternatives").hidden = true;
    $("sourceCheckStatus").textContent =
      "Проверка начала потока не подтверждает воспроизведение или наличие всех разрешений.";
    $("sourceCheck").disabled = sourceCheckBusy;
  }
  function setupSourceChecks() {
    $("sourceCheck").onclick = () => runSourceChecks(0);
    $("sourceCheckMore").onclick = () => runSourceChecks(sourceCheckOffset);
  }
  async function runSourceChecks(offset) {
    if (sourceCheckBusy || view !== "detail" || !current) return;
    let list = activeSources();
    if (!list.length) {
      $("sourceCheckStatus").textContent =
        "Нет подключённых источников для этой серии.";
      return;
    }
    if (!window.anikai?.probeSources) {
      $("sourceCheckStatus").textContent = "Требуется desktop-сборка.";
      return;
    }
    if (offset >= list.length) offset = 0;
    const seq = ++sourceCheckRun,
      scope = key(),
      batch = list.slice(offset, offset + 12),
      rows = $("sourceCheckRows");
    sourceCheckBusy = true;
    $("sourceCheck").disabled = true;
    $("sourceCheckMore").hidden = true;
    if (!offset) rows.replaceChildren();
    rows.hidden = false;
    $("sourceCheckStatus").textContent =
      "Проверяем " +
      (offset + 1) +
      "–" +
      (offset + batch.length) +
      " из " +
      list.length +
      " источников…";
    try {
      const checks = await window.anikai.probeSources(
        batch.map((s) => ({
          id: s.id,
          type: ["hls", "dash", "file"].includes(s.type) ? s.type : "auto",
          url:
            s.variants?.find((v) => v.height === preferredHeight())?.url ||
            s.url,
        })),
      );
      if (seq !== sourceCheckRun || view !== "detail" || key() !== scope)
        return;
      const available = verifiedAlternatives(batch, checks);
      const alternatives = $("sourceAlternatives");
      alternatives.replaceChildren();
      if (available.length) {
        alternatives.hidden = false;
        alternatives.append(
          el("strong", "", "Доступные альтернативы этой серии"),
          el(
            "p",
            "sub",
            "Поток отвечает и уже сопоставлен с выбранным тайтлом, сезоном и серией.",
          ),
        );
        for (const source of available) {
          const button = el("button", "", "✓ " + source.name);
          button.type = "button";
          button.title = "Открыть проверенный альтернативный источник";
          button.onclick = () => {
            if (view !== "detail" || key() !== scope) return;
            const match = activeSources().find((item) => item.id === source.id);
            if (!match) return;
            $("dub").value = match.id;
            $("dub").dispatchEvent(new Event("change"));
          };
          alternatives.append(button);
        }
      }
      for (const s of batch) {
        let r = checks.find((x) => x.id === s.id),
          state = r?.state;
        let reasons = {
          "prefix-ok": "Начало потока доступно",
          redirect: "Перенаправление — не проверено",
          "unsupported-address": "Локальный / непроверяемый адрес",
          "type-mismatch": "Тип отличается",
          unrecognized: "Формат не распознан",
          dns: "DNS недоступен",
          timeout: "Таймаут",
          network: "Ошибка сети",
          interrupted: "Ответ прерван",
        };
        let reason =
          reasons[r?.reason] ||
          (/^HTTP [1-5]\d\d$/.test(r?.reason || "")
            ? r.reason
            : "Не проверено");
        let row = el("div", "smallbuttons");
        let b = el("button", "", s.name);
        b.type = "button";
        b.onclick = () => {
          if (view !== "detail" || key() !== scope) return;
          let match = activeSources().find((x) => x.id === s.id);
          if (!match) return;
          $("dub").value = match.id;
          $("dub").dispatchEvent(new Event("change"));
        };
        row.append(
          b,
          el(
            "span",
            "sub",
            (state === "reachable" ? "✓ " : state === "failed" ? "× " : "? ") +
              reason +
              (Number.isFinite(r?.ms) ? " · " + r.ms + " мс" : ""),
          ),
        );
        rows.append(row);
      }
      sourceCheckOffset = offset + batch.length;
      $("sourceCheckMore").hidden = sourceCheckOffset >= list.length;
      $("sourceCheckStatus").textContent =
        "Проверено " +
        sourceCheckOffset +
        " из " +
        list.length +
        ". Это проверка начала ответа, не фактического просмотра.";
      report("source-check", "completed");
    } catch {
      if (seq === sourceCheckRun && view === "detail" && key() === scope) {
        $("sourceCheckStatus").textContent = "Проверка источников недоступна.";
        $("sourceCheckMore").hidden = !offset;
      }
    } finally {
      sourceCheckBusy = false;
      $("sourceCheck").disabled = false;
    }
  }
  async function commitProviderState(nextSources, feeds) {
    if (blocked || !window.anikai?.saveProviderState)
      throw Error("Требуется обновлённая desktop-сборка");
    feedCommitPending = true;
    try {
      await window.anikai.saveProviderState(storedSources(nextSources), feeds);
      sources = nextSources;
      settings.providerFeeds = feeds;
    } finally {
      feedCommitPending = false;
      if (feedSettingsDirty) {
        feedSettingsDirty = false;
        put("settings", settings);
      }
    }
  }
  let feedBusy = false,
    feedLastAttempt = new Map();
  const FEED_INTERVAL = 6 * 60 * 60 * 1000,
    FEED_RETRY = 30 * 60 * 1000;
  function feedControls(busy) {
    feedBusy = busy;
    for (const id of ["feedSync", "feedRemove", "feedSyncAll"])
      $(id).disabled = busy;
  }
  function autoFeedAllowed() {
    return (
      !!settings.autoProviderFeeds &&
      !restoring &&
      view !== "detail" &&
      !document.querySelector("dialog[open]") &&
      !document.hidden
    );
  }
  function feedResults(rows) {
    let target = $("feedResults");
    target.replaceChildren();
    for (const row of rows) {
      let line = el("div", "sub");
      line.textContent = row.url + " — " + row.message;
      target.append(line);
    }
  }
  async function syncOneFeed(url, expectedId, automatic = false) {
    let r = await window.anikai.fetchProviderFeed(url);
    if (
      expectedId &&
      (r.id !== expectedId || settings.providerFeeds?.[expectedId]?.url !== url)
    )
      throw Error("Каталог изменился");
    if (restoring || (automatic && !autoFeedAllowed())) return null;
    let mapped = parseProviderCatalogue(r.data),
      feeds = { ...(settings.providerFeeds || {}) };
    if (!feeds[r.id] && Object.keys(feeds).length >= 8)
      throw Error("Не более 8 подключённых каталогов");
    let result = replaceProviderFeed(sources, mapped, r.id);
    if (JSON.stringify(result.sources).length > 9500000)
      throw Error("Хранилище источников переполнено");
    feeds[r.id] = { url: r.url, updated: Date.now(), count: result.count };
    await commitProviderState(result.sources, feeds);
    return { id: r.id, count: result.count };
  }
  async function syncAllFeeds(automatic = false) {
    if (
      feedBusy ||
      restoring ||
      !window.anikai?.fetchProviderFeed ||
      (automatic && !autoFeedAllowed())
    )
      return;
    let now = Date.now(),
      entries = Object.entries(settings.providerFeeds || {}).filter(
        ([id, f]) =>
          /^[a-f0-9]{64}$/.test(id) &&
          typeof f?.url === "string" &&
          (!automatic ||
            ((!Number.isFinite(f.updated) ||
              now - f.updated >= FEED_INTERVAL) &&
              now - (feedLastAttempt.get(id) || 0) >= FEED_RETRY)),
      );
    if (!entries.length) {
      if (!automatic)
        $("feedStatus").textContent = "Нет подключённых каталогов.";
      return;
    }
    feedControls(true);
    let rows = [],
      ok = 0,
      failed = 0,
      skipped = 0;
    try {
      for (const [id, f] of entries) {
        if (restoring || (automatic && !autoFeedAllowed())) {
          skipped = entries.length - rows.length;
          break;
        }
        $("feedStatus").textContent =
          "Обновление каталогов: " + (rows.length + 1) + " / " + entries.length;
        feedLastAttempt.set(id, Date.now());
        try {
          let result = await syncOneFeed(f.url, id, automatic);
          if (!result) {
            skipped = entries.length - rows.length;
            break;
          }
          ok++;
          rows.push({
            url: f.url,
            message: "Обновлён · потоков: " + result.count,
          });
        } catch {
          failed++;
          rows.push({
            url: f.url,
            message: "Ошибка обновления · прежние источники сохранены",
          });
        }
        feedResults(rows);
      }
      updateFeedList();
      if (ok) refreshCurrentSources();
      $("feedStatus").textContent =
        "Каталоги: обновлено " +
        ok +
        ", ошибок " +
        failed +
        ", отложено " +
        skipped +
        ".";
    } finally {
      feedControls(false);
    }
  }
  function setupFeeds() {
    updateFeedList();
    $("autoProviderFeeds").checked = !!settings.autoProviderFeeds;
    $("autoProviderFeeds").onchange = () => {
      settings.autoProviderFeeds = $("autoProviderFeeds").checked;
      put("settings", settings);
      if (settings.autoProviderFeeds) void syncAllFeeds(true);
    };
    $("feedSyncAll").onclick = () => syncAllFeeds();
    setTimeout(() => syncAllFeeds(true), 10000);
    setInterval(() => syncAllFeeds(true), 60000);
    $("feedList").onchange = () => {
      let f = settings.providerFeeds?.[$("feedList").value];
      if (f) $("feedUrl").value = f.url;
    };
    $("feedSync").onclick = async () => {
      if (feedBusy || restoring) return;
      let url = $("feedUrl").value.trim();
      if (!url || !window.anikai?.fetchProviderFeed) {
        $("feedStatus").textContent =
          "Укажите HTTPS-адрес в desktop-приложении.";
        return;
      }
      if (
        !confirm(
          "Подключить каталог, на использование которого у вас есть разрешение?",
        )
      )
        return;
      feedControls(true);
      feedResults([]);
      $("feedStatus").textContent = "Загрузка каталога…";
      try {
        let result = await syncOneFeed(url);
        if (!result) throw Error("Обновление отложено");
        updateFeedList();
        $("feedList").value = result.id;
        $("feedStatus").textContent =
          "Каталог обновлён · потоков: " +
          result.count +
          ". Доступность проверяется при воспроизведении.";
        refreshCurrentSources();
      } catch (e) {
        $("feedStatus").textContent =
          "Не удалось обновить: " + String(e.message).slice(0, 200);
      } finally {
        feedControls(false);
      }
    };
    $("feedRemove").onclick = async () => {
      if (feedBusy || restoring) return;
      let id = $("feedList").value;
      if (
        !settings.providerFeeds?.[id] ||
        !confirm("Отключить каталог? Ручные и локальные источники сохранятся.")
      )
        return;
      feedControls(true);
      try {
        const feeds = { ...settings.providerFeeds };
        delete feeds[id];
        await commitProviderState(
          replaceProviderFeed(sources, {}, id).sources,
          feeds,
        );
        feedLastAttempt.delete(id);
        updateFeedList();
        $("feedUrl").value = "";
        $("feedStatus").textContent = "Каталог отключён.";
        feedResults([]);
        refreshCurrentSources();
      } catch (e) {
        $("feedStatus").textContent =
          "Не удалось отключить: " + String(e.message).slice(0, 200);
      } finally {
        feedControls(false);
      }
    };
  }

  function setupExtended() {
    $("exportList").onclick = async () => {
      try {
        if (!window.anikai?.exportAnimeList)
          throw Error("Требуется desktop-сборка");
        const ok = await window.anikai.exportAnimeList();
        setStatus(
          "settingsStatus",
          ok ? "Список сохранён." : "Сохранение отменено.",
        );
      } catch (e) {
        setStatus("settingsStatus", e.message, true);
      }
    };
    $("importList").onclick = () => $("listFile").click();
    $("listFile").onchange = async () => {
      try {
        const f = $("listFile").files[0];
        if (!f) return;
        if (f.size > 5000000) throw Error("Список слишком большой");
        const d = JSON.parse(await f.text());
        if (blocked || !window.anikai?.mergeAnimeList)
          throw Error("Требуется desktop-сборка");
        if (feedCommitPending || restoring) throw Error("Дождитесь сохранения");
        if (
          !confirm(
            "Добавить новые тайтлы? Существующие статусы и оценки сохранятся.",
          )
        )
          return;
        video.pause();
        saveProgress(true);
        const res = await window.anikai.mergeAnimeList(d);
        library = res.library;
        if (view === "detail") renderDetailTop();
        else loadCatalog();
        setStatus(
          "settingsStatus",
          "Добавлено: " + res.added + " · пропущено: " + res.skipped,
        );
      } catch (e) {
        setStatus("settingsStatus", "Ошибка списка: " + e.message, true);
      } finally {
        $("listFile").value = "";
      }
    };
    $("closeToTray").checked = !!settings.closeToTray;
    $("closeToTray").onchange = () => {
      settings.closeToTray = $("closeToTray").checked;
      put("settings", settings);
    };
    window.anikai?.onSystemPause?.(() => {
      clearReconnect();
      playIntent = false;
      video.pause();
      saveProgress(true);
    });
    $("autoBackup").checked = !!settings.autoBackup;
    $("autoBackup").onchange = () => {
      settings.autoBackup = $("autoBackup").checked;
      put("settings", settings);
      $("autoBackupStatus").textContent = settings.autoBackup
        ? "Автокопирование включено при запущенном приложении."
        : "Автокопирование отключено.";
    };
    $("backupNow").onclick = async () => {
      try {
        if (!window.anikai?.dailyBackup)
          throw Error("Требуется desktop-сборка");
        const result = await window.anikai.dailyBackup();
        $("autoBackupStatus").textContent = result.created
          ? "Сегодняшняя копия создана."
          : "Сегодняшняя копия уже существует.";
      } catch (e) {
        $("autoBackupStatus").textContent = "Ошибка копии: " + e.message;
      }
    };
    $("backupFolder").onclick = async () => {
      try {
        if (!window.anikai?.openBackupFolder)
          throw Error("Требуется desktop-сборка");
        await window.anikai.openBackupFolder();
      } catch (e) {
        $("autoBackupStatus").textContent = e.message;
      }
    };

    setupFeeds();
    setupSourceChecks();
    const keyLabels = {
      play: "Воспроизведение / пауза",
      fullscreen: "Полный экран",
      mute: "Звук",
      back: "Назад 10 секунд",
      forward: "Вперёд 10 секунд",
      volumeUp: "Громче",
      volumeDown: "Тише",
      next: "Следующая серия",
    };
    const keyNames = {
      Space: "Пробел",
      ArrowLeft: "←",
      ArrowRight: "→",
      ArrowUp: "↑",
      ArrowDown: "↓",
      "": "Отключено",
    };
    const availableKeys = [
      "",
      "Space",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      ...Array.from(
        { length: 26 },
        (_, i) => "Key" + String.fromCharCode(65 + i),
      ),
    ];
    function renderHotkeys() {
      const box = $("hotkeyRows");
      box.replaceChildren();
      let map = normalizeHotkeys(settings.hotkeys);
      for (const [action, label] of Object.entries(keyLabels)) {
        const row = el("label", "field", label),
          sel = el("select");
        sel.id = "hotkey-" + action;
        for (const code of availableKeys)
          option(sel, code, keyNames[code] ?? code.slice(3));
        sel.value = map[action];
        sel.onchange = () => {
          const result = changeHotkey(settings.hotkeys, action, sel.value);
          if (!result) {
            sel.value = map[action];
            $("hotkeyStatus").textContent =
              "Клавиша уже используется. Сначала освободите её.";
            return;
          }
          settings.hotkeys = result;
          put("settings", settings);
          $("hotkeyStatus").textContent = "Сохранено.";
          renderHotkeys();
        };
        row.append(sel);
        box.append(row);
      }
    }
    renderHotkeys();
    $("hotkeyReset").onclick = () => {
      settings.hotkeys = { ...defaultHotkeys };
      put("settings", settings);
      renderHotkeys();
      $("hotkeyStatus").textContent = "Настройки сброшены.";
    };
    $("bufferProfile").value = ["economy", "stable"].includes(
      settings.bufferProfile,
    )
      ? settings.bufferProfile
      : "balanced";
    $("bufferProfile").onchange = () => {
      settings.bufferProfile = $("bufferProfile").value;
      put("settings", settings);
      $("hotkeyStatus").textContent =
        "Профиль буфера применяется при следующем подключении HLS.";
    };
    $("hlsPreview").checked = settings.hlsPreview !== false;
    $("hlsPreview").onchange = () => {
      settings.hlsPreview = $("hlsPreview").checked;
      put("settings", settings);
      clearPreview();
    };
    $("remotePreview").checked = settings.remotePreview !== false;
    $("remotePreview").onchange = () => {
      settings.remotePreview = $("remotePreview").checked;
      put("settings", settings);
    };

    $("featuredPrev").onclick = () => {
      if (featuredList.length) {
        featuredIndex =
          (featuredIndex + featuredList.length - 1) % featuredList.length;
        showFeatured();
      }
    };
    $("featuredNext").onclick = () => {
      if (featuredList.length) {
        featuredIndex = (featuredIndex + 1) % featuredList.length;
        showFeatured();
      }
    };
    const imageGeneration = {};
    const avatarIcons = {
      sakura: "✿",
      moon: "☾",
      fox: "狐",
      star: "✦",
      wave: "波",
      cat: "猫",
    };
    function paintAvatar(node, p) {
      node.replaceChildren();
      node.dataset.preset = p.preset;
      if (p.avatar) {
        const img = el("img");
        img.src = p.avatar;
        img.alt = "Мой аватар";
        img.onerror = () =>
          node.replaceChildren(document.createTextNode(avatarIcons[p.preset]));
        node.append(img);
      } else node.textContent = avatarIcons[p.preset];
    }
    function paintPersonal() {
      const p = personalAppearance(settings),
        body = document.body,
        n = nextPrefs(settings);
      if (
        !n.lowPower &&
        !settings.reduceMotion &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        p.wallpaper =
          personalGif(settings.wallpaperGif, 2800000) || p.wallpaper;
        p.avatar = personalGif(settings.avatarGif) || p.avatar;
      }
      $("profileName").textContent = n.nickname || "Мой профиль";
      $("navNickname").textContent = n.nickname || "Профиль";
      $("profileNickname").value = n.nickname;
      $("profileCover").style.backgroundImage = n.cover
        ? 'linear-gradient(#12102080,#121020b0),url("' + n.cover + '")'
        : "";
      $("profileCover").classList.toggle("has-cover", !!n.cover);
      body.style.setProperty("--panel-opacity", n.opacity + "%");
      $("panelOpacity").value = n.opacity;
      $("panelOpacityValue").textContent = n.opacity + "%";
      body.classList.toggle("low-power", n.lowPower);
      $("lowPower").checked = n.lowPower;
      body.classList.toggle("theater-mode", n.theater);
      $("playerTheater").setAttribute("aria-pressed", String(n.theater));
      $("autoQualityCap").value = String(n.cap);
      $("carryPosition").checked = n.carryPosition;
      body.classList.toggle("anime-style", p.style);
      body.classList.toggle("custom-wallpaper", !!p.wallpaper);
      body.style.setProperty("--wallpaper-dim", String(p.dim / 100));
      body.style.setProperty(
        "--user-wallpaper",
        p.wallpaper ? 'url("' + p.wallpaper + '")' : "none",
      );
      $("wallpaperPreview").style.backgroundImage = p.wallpaper
        ? 'url("' + p.wallpaper + '")'
        : "";
      $("wallpaperPreview").textContent = p.wallpaper ? "" : "Мои обои";
      $("wallpaperDim").value = String(p.dim);
      $("wallpaperDimValue").textContent = p.dim + "%";
      $("animeStyle").checked = p.style;
      paintAvatar($("navAvatar"), p);
      paintAvatar($("profileAvatar"), p);
      for (const b of $("avatarChoices").children) {
        const active = !p.avatar && b.dataset.avatar === p.preset;
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", String(active));
      }
    }
    for (const preset of avatarPresets) {
      const b = el("button", "avatar-choice", avatarIcons[preset]);
      b.type = "button";
      b.dataset.avatar = preset;
      b.dataset.preset = preset;
      b.setAttribute("aria-label", "Аватар " + preset);
      b.onclick = () => {
        imageGeneration.avatar = (imageGeneration.avatar || 0) + 1;
        settings.avatarPreset = preset;
        delete settings.avatarImage;
        delete settings.avatarGif;
        put("settings", settings);
        paintPersonal();
      };
      $("avatarChoices").append(b);
    }
    async function imageFromFile(file, avatar) {
      if (
        !file ||
        !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
        file.size > 20 * 1024 * 1024
      )
        throw Error("Выберите PNG, JPG или WebP до 20 МБ.");
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const w = img.naturalWidth,
          h = img.naturalHeight;
        if (!w || !h || w * h > 40000000)
          throw Error("Слишком большое разрешение изображения.");
        const c = document.createElement("canvas"),
          ctx = c.getContext("2d");
        if (avatar) {
          c.width = c.height = 256;
          const side = Math.min(w, h);
          ctx.fillStyle = "#25213a";
          ctx.fillRect(0, 0, 256, 256);
          ctx.drawImage(
            img,
            (w - side) / 2,
            (h - side) / 2,
            side,
            side,
            0,
            0,
            256,
            256,
          );
        } else {
          const scale = Math.min(1, 1600 / Math.max(w, h));
          c.width = Math.max(1, Math.round(w * scale));
          c.height = Math.max(1, Math.round(h * scale));
          ctx.fillStyle = "#14111e";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
        }
        const data = c.toDataURL("image/jpeg", 0.84);
        if (data.length > (avatar ? 300000 : 1600000))
          throw Error("Изображение слишком велико после обработки.");
        return data;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    for (const [kind, status] of [
      ["wallpaper", "appearanceStatus"],
      ["avatar", "avatarStatus"],
      ["profileCover", "profileCoverStatus"],
    ]) {
      const field = $(kind + "File");
      imageGeneration[kind] = 0;
      $(kind + "Choose").onclick = () => field.click();
      $(kind + "Reset").onclick = () => {
        imageGeneration[kind]++;
        delete settings[kind + "Image"];
        delete settings[kind + "Gif"];
        if (kind === "avatar") settings.avatarPreset = "sakura";
        put("settings", settings);
        paintPersonal();
        $(status).textContent = "Сброшено.";
      };
      field.onchange = async () => {
        const file = field.files[0];
        if (!file) return;
        const id = ++imageGeneration[kind];
        try {
          let gif = "",
            still = file;
          if (file.type === "image/gif" && kind !== "profileCover") {
            const limit = kind === "avatar" ? 1024 * 1024 : 2 * 1024 * 1024,
              side = kind === "avatar" ? 512 : 1280;
            if (file.size > limit) throw Error("GIF слишком большой.");
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (
              bytes.length < 10 ||
              !["GIF87a", "GIF89a"].includes(
                String.fromCharCode(...bytes.slice(0, 6)),
              )
            )
              throw Error("Неверный GIF.");
            const w = bytes[6] + 256 * bytes[7],
              h = bytes[8] + 256 * bytes[9];
            if (!w || !h || w > side || h > side)
              throw Error("GIF: максимальная сторона " + side + " пикселей.");
            const url = URL.createObjectURL(file);
            try {
              const im = new Image();
              im.src = url;
              await im.decode();
              const c = document.createElement("canvas");
              c.width = w;
              c.height = h;
              c.getContext("2d").drawImage(im, 0, 0, w, h);
              still = new File(
                [await new Promise((r) => c.toBlob(r, "image/png"))],
                "frame.png",
                { type: "image/png" },
              );
              gif = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
              });
            } finally {
              URL.revokeObjectURL(url);
            }
          }
          const data = await imageFromFile(still, kind === "avatar");
          if (id !== imageGeneration[kind]) return;
          settings[kind + "Image"] = data;
          if (gif) settings[kind + "Gif"] = gif;
          else delete settings[kind + "Gif"];
          put("settings", settings);
          paintPersonal();
          $(status).textContent = "Сохранено.";
        } catch (e) {
          if (id === imageGeneration[kind])
            $(status).textContent = "Ошибка: " + e.message;
        } finally {
          field.value = "";
        }
      };
    }
    $("wallpaperDim").oninput = () => {
      settings.wallpaperDim = Number($("wallpaperDim").value);
      paintPersonal();
    };
    $("wallpaperDim").onchange = () => put("settings", settings);
    $("animeStyle").onchange = () => {
      settings.animeStyle = $("animeStyle").checked;
      put("settings", settings);
      paintPersonal();
    };
    function theme() {
      paintPersonal();
      const p = appearancePrefs(settings);
      document.body.dataset.accent = p.accent;
      document.body.dataset.density = p.density;
      document.body.classList.toggle("reduce-motion", p.reduceMotion);
      $("cardDensity").value = p.density;
      $("homeBanner").checked = p.banner;
      $("homeResume").checked = p.resume;
      $("reduceMotion").checked = p.reduceMotion;
      document.body.classList.toggle("side-nav", !!settings.sidebarMode);
      $("search").placeholder = settings.sidebarMode ? "Поиск" : "Поиск аниме";
      $("sidebarMode").checked = !!settings.sidebarMode;
      $("sidebarToggle").textContent = settings.sidebarMode
        ? "Верхнее меню"
        : "Боковое меню";
      $("accentTheme").value = document.body.dataset.accent;
      $("autoSkipEnding").checked = !!settings.autoSkipEnding;
      $("releaseReminder").checked = !!settings.releaseReminder;
      $("nativeReminder").checked = !!settings.nativeReminder;
    }
    theme();
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener(
      "change",
      paintPersonal,
    );
    $("profileNickname").onchange = () => {
      settings.profileNickname = $("profileNickname").value.trim().slice(0, 40);
      put("settings", settings);
      paintPersonal();
    };
    $("panelOpacity").oninput = () => {
      settings.panelOpacity = Number($("panelOpacity").value);
      paintPersonal();
    };
    $("panelOpacity").onchange = () => put("settings", settings);
    $("lowPower").onchange = () => {
      settings.lowPower = $("lowPower").checked;
      if (settings.lowPower) clearPreview();
      put("settings", settings);
      paintPersonal();
      if (view !== "detail") renderCards(unfilteredCards);
    };
    $("autoQualityCap").onchange = () => {
      settings.autoQualityCap = Number($("autoQualityCap").value);
      if (selectedSource?.variants?.length && $("quality").value === "-1") {
        const variant = variantFor(
          selectedSource.variants,
          0,
          settings.autoQualityCap,
        );
        if (variant && variant.height !== selectedHeight) {
          const t = resumePosition(),
            play = playIntent || !video.paused;
          saveProgress(true);
          startSource(selectedSource, 0, t, play);
        }
      }
      put("settings", settings);
      if (
        hls &&
        !selectedSource?.variants?.length &&
        $("quality").value === "-1"
      )
        hls.autoLevelCapping = hlsCapIndex(hls.levels, nextPrefs(settings).cap);
    };
    $("carryPosition").onchange = () => {
      settings.carryPosition = $("carryPosition").checked;
      put("settings", settings);
    };
    $("playerTheater").onclick = () => {
      settings.theaterMode = !nextPrefs(settings).theater;
      put("settings", settings);
      paintPersonal();
    };
    $("studioPage").onchange = () => {
      delete $("studioPage").dataset.pending;
      renderCards(unfilteredCards);
    };
    $("randomAnime").onclick = () => {
      if (lastCards.length)
        openAnime(lastCards[Math.floor(Math.random() * lastCards.length)]);
    };
    setInterval(() => {
      if ($("scheduleDialog").open)
        for (const e of $("scheduleRows").querySelectorAll("[data-at]"))
          e.textContent = countdownLabel(e.dataset.at);
    }, 30000);
    $("homeContinueAll").onclick = () => changeView("continue");
    for (const id of [
      "cardDensity",
      "homeBanner",
      "homeResume",
      "reduceMotion",
    ])
      $(id).onchange = () => {
        settings[id] = $(id).type === "checkbox" ? $(id).checked : $(id).value;
        put("settings", settings);
        theme();
        updateHomeVisibility();
        if (view === "catalog") renderFeatured(lastCards);
      };
    for (const id of [
      "accentTheme",
      "sidebarMode",
      "autoSkipEnding",
      "releaseReminder",
      "nativeReminder",
    ])
      $(id).onchange = () => {
        settings[id] = $(id).type === "checkbox" ? $(id).checked : $(id).value;
        put("settings", settings);
        theme();
      };
    $("sidebarToggle").onclick = () => {
      settings.sidebarMode = !settings.sidebarMode;
      put("settings", settings);
      theme();
    };
    $("providerCatalogueOpen").onclick = () =>
      $("providerCatalogueFile").click();
    $("providerCatalogueFile").onchange = async () => {
      let f = $("providerCatalogueFile").files[0];
      try {
        if (!f) return;
        if (f.size > 2000000) throw Error("Файл больше 2 МБ");
        const mapped = parseProviderCatalogue(JSON.parse(await f.text()));
        if (
          !confirm(
            "Подключить каталог собственных или разрешённых видеопотоков по точным ID?",
          )
        )
          return;
        if (feedCommitPending) throw Error("Дождитесь сохранения каталога");
        let n = 0;
        for (const [key, list] of Object.entries(mapped)) {
          let m = mergeSources(sources[key] || [], list);
          sources[key] = m.list;
          n += m.added;
        }
        put("sources", sources);
        $("providerCatalogueStatus").textContent =
          "Добавлено потоков: " + n + ". Тайтлы сопоставляются по ID.";
        if (current && view === "detail") {
          renderEpisodes();
          if (!selectedSource) loadSources();
          else {
            let known = new Set([...$("dub").options].map((x) => x.value));
            activeSources().forEach((x) => {
              if (!known.has(x.id)) option($("dub"), x.id, x.name);
            });
          }
        }
      } catch (e) {
        $("providerCatalogueStatus").textContent =
          "Ошибка импорта: " + e.message;
      } finally {
        $("providerCatalogueFile").value = "";
      }
    };
    $("statsOpen").onclick = () => {
      renderStats();
      emit("profile");
      $("statsDialog").showModal();
    };
    $("collectionCreate").onclick = () => {
      let name = $("collectionName").value.trim();
      if (!name || name.length > 60) return;
      if (Object.keys(settings.collections).length >= 50) {
        $("statsStatus").textContent = "Не более 50 коллекций";
        return;
      }
      let id = crypto.randomUUID?.() || String(Date.now());
      settings.collections[id] = { name, items: {} };
      $("collectionName").value = "";
      put("settings", settings);
      renderStats();
      if (view === "detail") renderDetailTop();
    };
    $("desktopShortcut").onclick = async () => {
      try {
        if (!window.anikai?.desktopShortcut) throw Error();
        let r = await window.anikai.desktopShortcut();
        $("settingsStatus").textContent = r.exists
          ? "Ярлык уже существует."
          : "Ярлык ANIKAI создан.";
      } catch {
        $("settingsStatus").textContent =
          "Ярлык доступен только в Windows или не удалось создать файл.";
      }
    };
    $("backupNative").onclick = async () => {
      try {
        if (!window.anikai?.backupLibrary) {
          $("exportData").click();
          return;
        }
        let ok = await window.anikai.backupLibrary();
        $("settingsStatus").textContent = ok
          ? "Резервная копия сохранена. Локальные видеофайлы не копируются."
          : "Сохранение отменено.";
      } catch {
        $("settingsStatus").textContent = "Не удалось сохранить копию.";
      }
    };
    let lastSample = null,
      dirty = 0;
    function flushStats() {
      if (dirty > 0) {
        dirty = 0;
        put("settings", settings);
      }
    }
    video.addEventListener("timeupdate", () => {
      let sample = {
        id:
          current && !current.demo && selectedSource
            ? current.id + ":" + episode + ":" + selectedSource.id
            : null,
        wall: performance.now(),
        media: video.currentTime,
        rate: video.playbackRate,
        playing: !video.paused && !video.seeking && video.readyState >= 2,
      };
      let delta = sample.id ? watchedDelta(lastSample, sample) : 0;
      lastSample = sample;
      if (delta) {
        addWatch(
          settings.watchStats,
          current,
          selectedSource.studio || selectedSource.name,
          delta,
        );
        dirty += delta;
        if (dirty >= 15) flushStats();
      }
    });
    for (const n of [
      "pause",
      "seeking",
      "emptied",
      "ended",
      "ratechange",
      "waiting",
    ])
      video.addEventListener(n, () => {
        lastSample = null;
        flushStats();
      });
    window.addEventListener("pagehide", flushStats);
    // One short-lived auxiliary decoder, using the provider's ordinary HTTPS stream.
    const timeline = $("playerSeek"),
      preview = $("seekPreview"),
      canvas = $("seekCanvas"),
      frame = document.createElement("video");
    frame.preload = "metadata";
    frame.muted = true;
    frame.playsInline = true;
    let frameUrl = "",
      failedPreviewUrl = "",
      timer = 0,
      deadline = 0,
      target = 0,
      previewHls = null,
      frameKind = "",
      drawn = -1;
    function releaseDecoder() {
      clearTimeout(deadline);
      if (!frameUrl && !previewHls) return;
      if (previewHls) {
        const old = previewHls;
        previewHls = null;
        try {
          old.destroy();
        } catch {
          report("hls", "preview-dispose-failed");
        }
      }
      frame.pause();
      frame.removeAttribute("src");
      frame.load();
      frameUrl = "";
      frameKind = "";
      drawn = -1;
    }
    function clearPreview() {
      clearTimeout(timer);
      preview.hidden = true;
      canvas.hidden = true;
      releaseDecoder();
    }
    function failPreview(url) {
      if (frameUrl !== url || !url) return;
      failedPreviewUrl = url;
      canvas.hidden = true;
      releaseDecoder();
    }
    function drawPreview() {
      if (
        preview.hidden ||
        !frameUrl ||
        Math.abs(frame.currentTime - target) > 0.75 ||
        frame.readyState < 2 ||
        !frame.videoWidth
      )
        return;
      try {
        canvas.getContext("2d").drawImage(frame, 0, 0, 160, 90);
        canvas.hidden = false;
        clearTimeout(deadline);
        drawn = frame.currentTime;
        if (previewHls) previewHls.stopLoad();
      } catch {
        canvas.hidden = true;
      }
    }
    frame.addEventListener("seeked", drawPreview);
    frame.addEventListener("loadeddata", drawPreview);
    function seekFrame(load = true) {
      if (!frameUrl || preview.hidden) return;
      clearTimeout(deadline);
      const url = frameUrl;
      deadline = setTimeout(() => failPreview(url), 15000);
      if (previewHls && load) previewHls.startLoad(target);
      if (Number.isFinite(frame.duration) && frame.duration > 0) {
        try {
          const t = Math.max(0, Math.min(target, frame.duration - 0.1));
          if (Math.abs(frame.currentTime - t) < 0.1) drawPreview();
          else frame.currentTime = t;
        } catch {}
      }
    }
    frame.addEventListener("loadedmetadata", () => seekFrame(false));
    frame.addEventListener("error", () => {
      if (frameUrl) failPreview(frameUrl);
    });
    function startPreview(url, kind) {
      releaseDecoder();
      frameUrl = url;
      frameKind = kind;
      deadline = setTimeout(() => failPreview(url), 15000);
      if (kind === "local") frame.removeAttribute("crossorigin");
      else frame.crossOrigin = "anonymous";
      if (kind === "hls" && window.Hls?.isSupported?.()) {
        const instance = new window.Hls({
          autoStartLoad: false,
          startLevel: 0,
          capLevelToPlayerSize: false,
          enableWorker: true,
          maxBufferLength: 6,
          maxMaxBufferLength: 12,
          maxBufferSize: 8_000_000,
          backBufferLength: 0,
        });
        previewHls = instance;
        instance.on(window.Hls.Events.MANIFEST_PARSED, () => {
          if (previewHls !== instance || preview.hidden) return;
          instance.loadLevel = 0;
          seekFrame();
        });
        instance.on(window.Hls.Events.ERROR, (_, data) => {
          if (previewHls === instance && data?.fatal) failPreview(url);
        });
        instance.attachMedia(frame);
        instance.loadSource(url);
      } else if (
        kind === "hls" &&
        !frame.canPlayType("application/vnd.apple.mpegurl")
      ) {
        failPreview(url);
      } else {
        frame.src = url;
        frame.load();
      }
    }
    timeline.addEventListener("pointermove", (e) => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      const rect = timeline.getBoundingClientRect(),
        fraction = Math.max(
          0,
          Math.min(1, (e.clientX - rect.left) / rect.width),
        );
      target = fraction * video.duration;
      $("seekPreviewTime").textContent = formatMediaTime(target);
      preview.style.left = Math.max(10, Math.min(90, fraction * 100)) + "%";
      preview.hidden = false;
      if (Math.abs(drawn - target) > 0.75) canvas.hidden = true;
      clearTimeout(timer);
      let kind = previewKind(
          selectedSource,
          current?.demo,
          settings.remotePreview !== false && !nextPrefs(settings).lowPower,
        ),
        url = selectedSource?.url || "";
      if (
        !kind &&
        settings.hlsPreview !== false &&
        !nextPrefs(settings).lowPower
      ) {
        url = hlsPreviewURL(selectedSource);
        if (url) kind = "hls";
      }
      if (kind && url !== failedPreviewUrl) {
        timer = setTimeout(
          () => {
            if (preview.hidden) return;
            if (frameUrl !== url || frameKind !== kind) startPreview(url, kind);
            else seekFrame();
          },
          kind === "hls" ? 450 : kind === "remote" ? 400 : 160,
        );
      }
    });
    timeline.addEventListener("pointerleave", clearPreview);
    function stopPreview() {
      failedPreviewUrl = "";
      clearPreview();
    }
    extensions.push({ stop: stopPreview });
    video.addEventListener("emptied", stopPreview);
    $("releaseToastClose").onclick = () => ($("releaseToast").hidden = true);
    $("releaseToastOpen").onclick = () => {
      $("releaseToast").hidden = true;
      $("scheduleOpen").click();
    };
    async function reminders() {
      if (!settings.releaseReminder || !window.anikai?.calendar) return;
      try {
        const r = await window.anikai.calendar(),
          now = Date.now(),
          seen = settings.reminderSeen || {};
        let due = r.items.filter(
          (x) =>
            trackedSeason(
              x.anime,
              favorites,
              library,
              settings.confirmedLinks,
            ) &&
            Date.parse(x.at) <= now + 86400000 &&
            Date.parse(x.at) > now - 86400000 &&
            !seen[x.anime.id + ":" + x.ordinal],
        );
        if (!due.length) return;
        for (const x of due) seen[x.anime.id + ":" + x.ordinal] = now;
        for (const k of Object.keys(seen))
          if (now - seen[k] > 7 * 86400000) delete seen[k];
        settings.reminderSeen = seen;
        put("settings", settings);
        $("releaseToastText").textContent =
          "По расписанию в ближайшие сутки или недавно: " +
          due
            .map(
              (x) =>
                title(x.anime) +
                " · серия " +
                x.ordinal +
                " · " +
                new Date(x.at).toLocaleString("ru-RU", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
            )
            .slice(0, 3)
            .join("; ") +
          ". Озвучка может появиться позже.";
        $("releaseToast").hidden = false;
        if (settings.nativeReminder && window.anikai?.notifyRelease)
          await window.anikai.notifyRelease(due.length).catch(() => {});
      } catch {}
    }
    if (settings.releaseReminder) setTimeout(reminders, 4000);
    setInterval(reminders, 300000);
  }
}
