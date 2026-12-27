const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  net,
  powerSaveBlocker,
  Notification,
  Tray,
  Menu,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const libria = require("./libria.cjs").createLibria();
const { createYummy } = require("./yummy.cjs");
const { catalog, details, related, externalLinks } = require("./catalog.cjs");
const multi = require("./multi.cjs").createMulti({ catalog, details }, libria);
const {
  openStore,
  exportAnimeList,
  dailyBackup,
  portableBackup,
} = require("./store.cjs");
const { openSnapshots, createSnapshots } = require("./snapshot.cjs");
const { probeAll, probeEpisodes } = require("./network.cjs");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "anikai-app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  {
    scheme: "anikai-media",
    privileges: {
      corsEnabled: true,
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);
const smokeMode = process.argv.includes("--smoke-test");
const portableRoot = path.dirname(app.getAppPath());
const portable =
  !smokeMode &&
  process.argv.includes("--anikai-portable") &&
  fs.existsSync(path.join(portableRoot, ".anikai-portable"));
if (portable) {
  const data = path.join(portableRoot, "data");
  fs.mkdirSync(data, { recursive: true });
  app.setPath("userData", data);
  app.setPath("sessionData", data);
}
if (smokeMode) {
  app.setPath(
    "userData",
    fs.mkdtempSync(path.join(app.getPath("temp"), "anikai-smoke-")),
  );
}
function startupFailure(e) {
  console.error("STARTUP FAILURE:", e?.stack || String(e));
  if (smokeMode) {
    try {
      if (process.env.ANIKAI_SMOKE_REPORT)
        fs.writeFileSync(
          process.env.ANIKAI_SMOKE_REPORT,
          JSON.stringify({ ok: false, error: String(e) }),
        );
    } catch {}
    app.exit(1);
  } else {
    dialog.showErrorBox("ANIKAI — ошибка запуска", String(e));
    app.quit();
  }
}
let win,
  yummyWin,
  store,
  snapshotStore,
  media = {},
  backupTimer = null,
  trayControl = null;
const entry = "anikai-app://app/index.html";
const dist = path.resolve(__dirname, "../dist");
if (process.platform === "win32") app.setAppUserModelId("app.anikai.desktop");
const locked = app.requestSingleInstanceLock();
if (!locked) app.quit();
const { trustedFrame, createAwakeController } = require("./awake.cjs");
const awakeControl = createAwakeController({
  powerSaveBlocker,
  getWindow: () => win,
  entry,
  smokeMode,
});
function check(e) {
  if (!trustedFrame(e, win, entry)) throw Error("Недопустимый IPC");
}
function handle(name, fn) {
  ipcMain.handle(name, (e, ...args) => {
    check(e);
    return fn(...args);
  });
}
function awake(on) {
  return awakeControl.set(on);
}
function external(url) {
  try {
    let u = new URL(url);
    if (
      u.protocol === "https:" &&
      ["shikimori.io", "www.crunchyroll.com"].includes(u.hostname) &&
      !u.username &&
      !u.password
    )
      shell.openExternal(u.href);
  } catch {}
}
async function create() {
  console.log("ANIKAI: opening SQLite");
  const profiles = require("./profiles.cjs").profiles(app.getPath("userData"));
  const dataRoot = profiles.dir;
  handle("profiles", (action, value) => {
    const info = profiles.update(action, value);
    if (action === "select")
      setTimeout(() => {
        app.relaunch();
        win?.destroy();
        app.quit();
      }, 150);
    return info;
  });
  store = openStore(path.join(dataRoot, "anikai.sqlite"));
  media = store.get("localMedia") || {};
  try {
    snapshotStore = openSnapshots(path.join(dataRoot, "catalog-cache.sqlite"));
  } catch (e) {
    console.warn("Catalog cache unavailable", e.code || "SQLITE");
  }
  const snapshots = createSnapshots(
    { catalog },
    libria,
    snapshotStore || {
      save() {},
      get() {
        return null;
      },
      clear() {
        throw Error("Кэш недоступен");
      },
    },
  );
  ipcMain.handle("catalogSnapshot", (event, mode, q, previewId) => {
    check(event);
    if (!Number.isSafeInteger(previewId)) return snapshots.catalog(mode, q);
    const frame = event.senderFrame;
    return snapshots.catalog(mode, q, (preview) => {
      if (!trustedFrame(event, win, entry) || event.senderFrame !== frame) return;
      try {
        frame.send("catalog-preview", previewId, preview);
      } catch {
        // The window can close while the second provider is still loading.
      }
    });
  });
  handle("peekCatalog", (mode, q) => snapshots.peek(mode, q));
  handle("clearCatalogCache", () => snapshots.clear());
  protocol.handle("anikai-app", require("./static.cjs").staticHandler(dist));
  protocol.handle("anikai-media", async (req) => {
    const u = new URL(req.url);
    const f = Object.hasOwn(media, u.hostname) ? media[u.hostname] : null;
    if (
      u.pathname !== "/video" ||
      typeof f !== "string" ||
      !path.isAbsolute(f) ||
      !["GET", "HEAD"].includes(req.method)
    )
      return new Response("Not found", { status: 404 });
    try {
      const r = await net.fetch(pathToFileURL(f).href, {
        method: req.method,
        headers: req.headers,
      });
      const headers = new Headers(r.headers);
      if (path.extname(f).toLowerCase() === ".mkv")
        headers.set("Content-Type", "video/x-matroska");
      headers.set("Access-Control-Allow-Origin", "anikai-app://app");
      return new Response(r.body, { status: r.status, headers });
    } catch {
      return new Response("File unavailable", { status: 404 });
    }
  });
  let lastReleaseNotice = 0,
    releaseNotice = null;
  let lastDub = 0;
  handle("notifyDub", (text) => {
    const prefs = store.get("settings");
    if (
      !prefs?.trackDubs ||
      !prefs.nativeReminder ||
      typeof text !== "string" ||
      !Notification.isSupported() ||
      Date.now() - lastDub < 60000
    )
      return false;
    lastDub = Date.now();
    const note = new Notification({
      title: "ANIKAI · AniLiberty",
      body: text.slice(0, 200),
    });
    note.on("click", () => {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
      }
    });
    note.show();
    return true;
  });
  handle("notifyRelease", (count) => {
    const prefs = store.get("settings") || {};
    if (
      process.platform !== "win32" ||
      !prefs.releaseReminder ||
      !prefs.nativeReminder ||
      !Notification.isSupported() ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > 2000 ||
      Date.now() - lastReleaseNotice < 300000
    )
      return false;
    releaseNotice = new Notification({
      title: "ANIKAI · расписание",
      body:
        "Новых записей в вашем расписании: " +
        count +
        ". Дата выхода озвучки может отличаться.",
    });
    releaseNotice.on("click", () => {
      if (win) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
    releaseNotice.show();
    lastReleaseNotice = Date.now();
    return true;
  });
  const presence = require("./presence.cjs").discord();
  app.on("will-quit", presence.stop);
  handle("discord", (id, title, episode) =>
    presence.update(id, title, episode),
  );
  handle(
    "versions",
    require("./releases.cjs").releaseManager({
      app,
      dialog,
      shell,
      window: () => win,
    }),
  );
  const updater = require("./update-check.cjs").createUpdateCheck(
    app.getVersion(),
  );
  handle("checkUpdates", (repo) => updater.check(repo));
  handle("openUpdate", (url) =>
    updater.open(url, (link) => shell.openExternal(link)),
  );
  handle("calendar", require("./schedule.cjs").createCalendar());
  handle("openYummy", (alias) => {
    const page =
      typeof alias === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(alias)
        ? "https://ru.yummy-ani.me/catalog/item/" + alias
        : undefined;
    if (yummyWin && !yummyWin.isDestroyed()) {
      if (page) void yummyWin.loadURL(page).catch(() => {});
      yummyWin.focus();
      return true;
    }
    yummyWin = createYummy({
      BrowserWindow,
      dialog,
      parent: win,
      initial: page,
    });
    yummyWin.on("closed", () => {
      yummyWin = null;
    });
    return true;
  });
  handle("multiCatalog", (q) => multi.catalog(q || {}));
  handle("linkedDetails", (a) => multi.linked(a));
  handle("libriaCatalog", (q) => libria.catalog(q || {}));
  handle("libriaDetails", (id) => multi.editions(id));
  handle("runtimeDiagnostics", () => ({
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    sqlite: store.integrity() ? "ok" : "failed",
    gpuVideo: app.getGPUFeatureStatus().video_decode,
  }));
  handle("diagnostics", () => probeAll());
  let episodeProbe = null;
  handle(
    "probeEpisodes",
    () =>
      episodeProbe ||
      (episodeProbe = probeEpisodes(libria).finally(() => {
        episodeProbe = null;
      })),
  );
  const {
    readSeason,
    registerLocalVideos,
    registerVoiceFiles,
  } = require("./voice-files.cjs");
  function saveLocalMedia(next) {
    if (next === media) return;
    store.set("localMedia", next);
    media = next;
  }
  let importingVoices = false;
  handle("pickVoiceFolder", async (options) => {
    if (importingVoices) return null;
    importingVoices = true;
    try {
      const result = await dialog.showOpenDialog(win, {
        title: "Выберите папку одного сезона с озвучками",
        buttonLabel: "Добавить озвучки",
        properties: ["openDirectory"],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const active = store;
      const scan = await readSeason(result.filePaths[0]);
      const { matchVoiceFiles } = await import(
        pathToFileURL(path.join(dist, "voice-match.mjs")).href
      );
      if (!store || store !== active || !win || win.isDestroyed()) return null;
      const resolved = registerVoiceFiles(
        scan,
        options,
        matchVoiceFiles,
        media,
      );
      saveLocalMedia(resolved.media);
      return resolved.result;
    } catch (e) {
      if (e.code)
        throw Error(
          "Не удалось прочитать папку. Проверьте доступ и выберите её ещё раз.",
        );
      throw e;
    } finally {
      importingVoices = false;
    }
  });
  handle("pickVideos", async () => {
    let r = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "Видео",
          extensions: ["mp4", "webm", "ogv", "m4v", "mov", "mkv"],
        },
      ],
    });
    if (r.canceled) return [];
    if (r.filePaths.length > 300) throw Error("Не более 300 файлов за раз");
    // Match readSeason's canonical paths, including Windows short directory names.
    const active = store;
    const resolved = await Promise.all(
      r.filePaths.map((file) => fs.promises.realpath(file)),
    );
    if (!store || store !== active) return [];
    const paths = [...new Set(resolved)].sort((a, b) =>
      path.basename(a).localeCompare(path.basename(b), "ru", {
        numeric: true,
        sensitivity: "base",
      }),
    );
    for (let f of paths) {
      if (!/\.(mp4|webm|ogv|m4v|mov|mkv)$/i.test(f) || !fs.statSync(f).isFile())
        throw Error("Неподдерживаемый видеофайл");
    }
    const registered = registerLocalVideos(paths, media);
    saveLocalMedia(registered.media);
    return registered.files;
  });
  const { createQueue, free } = require("./downloads.cjs");
  const jobs = createQueue(dataRoot, {
    register(id, file) {
      media[id] = file;
      store.set("localMedia", media);
    },
    unregister(id) {
      delete media[id];
      store.set("localMedia", media);
    },
  });
  app.on("will-quit", () => jobs.close());
  handle("downloads", async (cmd, value) => {
    if (cmd === "list") return jobs.list();
    if (cmd === "add") {
      if (!Array.isArray(value) || !value.length || value.length > 100)
        throw Error("До 100 видео");
      const r = await dialog.showOpenDialog(win, {
        title: "Где сохранить видео?",
        properties: ["openDirectory", "createDirectory"],
      });
      if (r.canceled) return jobs.list();
      const dir = fs.realpathSync(r.filePaths[0]);
      const choice = await dialog.showMessageBox(win, {
        type: "question",
        title: "Загрузка видео",
        message:
          "Скачать " +
          value.length +
          " видео в " +
          dir +
          "? Свободно " +
          (free(dir) / 1024 ** 3).toFixed(1) +
          " ГБ.",
        detail:
          "Сохраняйте только свои видео или материалы, на скачивание которых у вас есть разрешение.",
        buttons: ["Отмена", "Скачать"],
        defaultId: 0,
        cancelId: 0,
      });
      return choice.response === 1 ? jobs.enqueue(dir, value) : jobs.list();
    }
    return jobs.command(cmd, value);
  });
  const backupDir = path.join(dataRoot, "backups");
  handle("exportAnimeList", async () => {
    const r = await dialog.showSaveDialog(win, {
      title: "Экспорт списка аниме",
      defaultPath: "ANIKAI-list.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (r.canceled || !r.filePath) return false;
    const text = JSON.stringify(exportAnimeList(store.load().library), null, 2);
    if (Buffer.byteLength(text) > 5000000)
      throw Error("Список слишком большой");
    await fs.promises.writeFile(r.filePath, text, { mode: 0o600 });
    return true;
  });
  handle("mergeAnimeList", (data) => store.mergeAnimeList(data));
  handle("dailyBackup", () => dailyBackup(backupDir, store.load()));
  handle("openBackupFolder", async () => {
    await fs.promises.mkdir(backupDir, { recursive: true });
    const error = await shell.openPath(backupDir);
    if (error) throw Error("Не удалось открыть папку копий");
    return true;
  });
  function autoBackupTick() {
    try {
      if (store.get("settings")?.autoBackup === true)
        dailyBackup(backupDir, store.load());
    } catch (e) {
      console.warn("Automatic backup failed", e.code || "BACKUP");
    }
  }
  if (!smokeMode) {
    backupTimer = setInterval(autoBackupTick, 60000);
    backupTimer.unref();
  }
  handle("load", () => {
    let { localMedia, ...data } = store.load();
    return data;
  });
  handle("store", (k, v) => {
    if (k === "localMedia") throw Error("Запрещено");
    store.set(k, v);
    if (k === "settings") trayControl?.sync();
  });
  handle("studios", require("./catalog.cjs").studios);
  handle("catalog", catalog);
  handle("details", details);
  handle("related", related);
  handle("externalLinks", externalLinks);
  const { voiceURL } = require("./voice-pages.cjs");
  handle("openVoice", (site, path) => shell.openExternal(voiceURL(site, path)));
  const discovery = require("./provider-discovery.cjs");
  handle("openOfficial", (url) => {
    const link = discovery.officialLink(url);
    if (!link) throw Error("Неподдерживаемая официальная площадка");
    return shell.openExternal(link.url);
  });
  let sourceProbePending = false;
  handle("probeSources", async (rows) => {
    if (sourceProbePending) throw Error("Проверка уже выполняется");
    sourceProbePending = true;
    try {
      return await discovery.probeSources(rows);
    } finally {
      sourceProbePending = false;
    }
  });
  handle("saveProviderState", (sources, feeds) =>
    store.saveProviderState(sources, feeds),
  );
  let feedPending = false;
  handle("fetchProviderFeed", async (url) => {
    if (feedPending) throw Error("Дождитесь окончания загрузки каталога");
    feedPending = true;
    try {
      return await discovery.readCatalogue(url);
    } finally {
      feedPending = false;
    }
  });
  handle("desktopShortcut", () => {
    if (process.platform !== "win32" || portable)
      throw Error("Ярлыки доступны только в обычной установке Windows");
    const shortcut = path.join(app.getPath("desktop"), "ANIKAI.lnk");
    if (fs.existsSync(shortcut)) return { exists: true };
    const direct =
      path.basename(process.execPath).toLowerCase() === "electron.exe";
    const ok = shell.writeShortcutLink(shortcut, "create", {
      target: process.execPath,
      args: direct ? '\"' + app.getAppPath() + '\"' : "",
      cwd: path.dirname(process.execPath),
      description: "ANIKAI Desktop",
      icon: path.join(__dirname, "../assets/icon.ico"),
      iconIndex: 0,
    });
    if (!ok) throw Error("Не удалось создать ярлык");
    return { exists: false };
  });
  handle("backupLibrary", async () => {
    const r = await dialog.showSaveDialog(win, {
      title: "Резервная копия ANIKAI (без локальных видеофайлов)",
      defaultPath:
        "ANIKAI-backup-" + new Date().toISOString().slice(0, 10) + ".json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (r.canceled || !r.filePath) return false;
    const data = portableBackup(store.load());
    await fs.promises.writeFile(r.filePath, JSON.stringify(data), {
      flag: "w",
      mode: 0o600,
    });
    return true;
  });
  handle(
    "cloud",
    require("./cloud.cjs").cloud({ dialog, window: () => win, store }),
  );
  const session = require("./room.cjs").room({
    mobile: path.join(__dirname, "../mobile"),
    send: (msg) => {
      if (win && !win.isDestroyed()) win.webContents.send("room-event", msg);
    },
    ask: async ({ host, control, share }) => {
      const file =
        share === "demo-audio"
          ? path.join(dist, "audio-test.mkv")
          : share === "demo"
            ? path.join(dist, "test-video.webm")
            : typeof share === "string" && Object.hasOwn(media, share)
              ? media[share]
              : null;
      if (share && !file)
        throw Error("Можно передавать только своё локальное видео");
      const r = await dialog.showMessageBox(win, {
        type: "question",
        message: "Открыть комнату в локальной сети " + host + "?",
        detail:
          "Ссылка даёт доступ к названию, позиции и чату на 4 часа. Используйте только доверенную сеть Wi-Fi. HTTP не шифруется. " +
          (control ? "Разрешено управление плеером. " : "") +
          (file
            ? "Зрители могут смотреть и сохранять файл " +
              path.basename(file) +
              ". Убедитесь, что у вас есть разрешение."
            : "Видео с компьютера передаваться не будет."),
        buttons: ["Отмена", "Открыть комнату"],
        defaultId: 0,
        cancelId: 0,
      });
      return r.response === 1 ? { file } : null;
    },
  });
  const online = require("./internet.cjs").inviteRoom({
    mobile: path.join(__dirname, "../mobile"),
    send: (msg) => {
      if (win && !win.isDestroyed()) win.webContents.send("room-event", msg);
    },
    ask: async ({ control, live }) => {
      const r = await dialog.showMessageBox(win, {
        type: "question",
        message: "Открыть интернет-комнату на 4 часа?",
        detail:
          "Cloudflare Quick Tunnel выдаст временную HTTPS-ссылку и будет передавать чат и данные подключения. Принимайте только знакомых гостей. " +
          (live
            ? "Гости увидят видео и услышат звук текущего тайтла через WebRTC. При прямом соединении участникам доступны сетевые адреса друг друга. Передавайте только материалы, которыми вы вправе делиться."
            : "Каждый участник открывает свою копию серии. Передаются название и положение плеера.") +
          (control ? " Гости смогут управлять воспроизведением." : ""),
        buttons: ["Отмена", "Создать комнату"],
        defaultId: 0,
        cancelId: 0,
      });
      return r.response === 1;
    },
  });
  let opening = false;
  async function routeRoom(cmd, data) {
    if (cmd === "saveGuest") {
      const file = await dialog.showSaveDialog(win, {
        title: "Сохранить гостевой плеер",
        defaultPath: "ANIKAI-Guest.html",
        filters: [{ name: "Плеер ANIKAI для браузера", extensions: ["html"] }],
      });
      if (file.canceled || !file.filePath) return false;
      if (path.extname(file.filePath).toLowerCase() !== ".html")
        throw Error("Сохраните файл с расширением .html");
      await fs.promises.copyFile(
        path.join(dist, "ANIKAI-Guest.html"),
        file.filePath,
      );
      return true;
    }
    if (cmd === "start") {
      if (opening || online.busy())
        throw Error("Сначала закройте текущую комнату");
      opening = true;
      try {
        if (await session.invoke("info"))
          throw Error("Сначала закройте текущую комнату");
        return await (data?.internet === true ? online : session).invoke(
          cmd,
          data,
        );
      } finally {
        opening = false;
      }
    }
    return (online.busy() ? online : session).invoke(cmd, data);
  }
  handle("room", routeRoom);
  app.on("before-quit", () => {
    online.stop();
    session.stop();
  });
  handle("restoreLibrary", (data) => {
    store.restore(data);
    return true;
  });
  handle("recoveryPoints", () => store.recoveryPoints());
  handle("restorePoint", (id) => store.restorePoint(id));
  handle("quit", () => {
    if (trayControl) trayControl.quit();
    else app.quit();
  });
  ipcMain.handle("awake", (event, on) => awakeControl.handle(event, on));
  handle("pickVideo", async () => {
    let r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [
        {
          name: "Видео",
          extensions: ["mp4", "webm", "ogv", "m4v", "mov", "mkv"],
        },
      ],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const active = store;
    const f = await fs.promises.realpath(r.filePaths[0]);
    if (!store || store !== active) return null;
    if (!fs.statSync(f).isFile()) throw Error("Не файл");
    const registered = registerLocalVideos([f], media);
    saveLocalMedia(registered.media);
    const { name, url } = registered.files[0];
    return { name, url };
  });
  console.log("ANIKAI: creating window");
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 750,
    minHeight: 550,
    backgroundColor: "#09090f",
    title: "ANIKAI Desktop",
    icon: path.join(__dirname, "../assets/icon.ico"),
    autoHideMenuBar: true,
    webPreferences: {
      // Expose embedded audio tracks to the player without enabling unrelated experiments.
      enableBlinkFeatures: "AudioVideoTracks",
      backgroundThrottling: !smokeMode,
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  win.webContents.on(
    "did-start-navigation",
    ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) online.stop();
    },
  );
  win.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url !== entry) {
      e.preventDefault();
      external(url);
    }
  });
  require("./fullscreen.cjs").configureFullscreen(win, (url) => url === entry);
  if (!smokeMode && process.platform === "win32") {
    trayControl = require("./system-tray.cjs").createSystemTray({
      app,
      win,
      Tray,
      Menu,
      icon: path.join(__dirname, "../assets/icon.ico"),
      enabled: () => store?.get("settings")?.closeToTray === true,
      requestPause: () => {
        if (!win.webContents.isDestroyed()) win.webContents.send("systemPause");
        awake(false);
      },
    });
  }
  let lastCrash = 0;
  win.webContents.on("render-process-gone", (_event, details) => {
    awake(false);
    if (smokeMode) {
      startupFailure(
        "Renderer terminated: " +
          details.reason +
          " (" +
          details.exitCode +
          ")",
      );
      return;
    }
    presence.stop();
    session.stop();
    online.stop();
    if (Date.now() - lastCrash > 60000 && !win.isDestroyed()) {
      lastCrash = Date.now();
      win.loadURL(entry).catch(startupFailure);
      return;
    }
    dialog.showErrorBox(
      "ANIKAI",
      "Интерфейс аварийно завершился. Перезапустите приложение.",
    );
  });
  win.on("close", () => awake(false));
  win.on("closed", () => {
    awake(false);
    win = null;
  });
  {
    win.webContents.on("preload-error", (_e, _path, error) =>
      console.error("Preload error:", String(error)),
    );
    win.webContents.on("did-fail-load", (_e, code, description) =>
      console.error("Load error:", code, description),
    );
    win.webContents.on("console-message", (event) => {
      if (event.level === "error" || event.level === "warning")
        console.error("Renderer:", event.message);
    });
  }
  try {
    await win.loadURL(entry);
    console.log("ANIKAI: document loaded");
    if (smokeMode) await require("./smoke.cjs").smoke(win, app);
  } catch (e) {
    startupFailure(e);
  }
}
if (locked) {
  app.on("second-instance", () => {
    if (win) {
      if (trayControl) trayControl.show();
      else {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    }
  });
  app.whenReady().then(create).catch(startupFailure);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    if (backupTimer) clearInterval(backupTimer);
    awakeControl.close();
    if (snapshotStore) {
      snapshotStore.close();
      snapshotStore = null;
    }
    if (store) {
      store.close();
      store = null;
    }
  });
}
