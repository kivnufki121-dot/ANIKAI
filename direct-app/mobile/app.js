const $ = (id) => document.getElementById(id),
  video = $("video"),
  info = $("info");
if (isSecureContext && navigator.serviceWorker && location.protocol !== "file:")
  navigator.serviceWorker.register("./sw.js").catch(() => {});
let token = location.hash.slice(1),
  joined = false,
  busy = false,
  online = false,
  last = {},
  local = "",
  timer,
  chat = "",
  selected = null,
  pendingFile;
if (token) history.replaceState(null, "", location.pathname);
let rows = [];
try {
  rows = JSON.parse(localStorage.aniLibrary || "[]");
} catch {}
function render() {
  $("rows").replaceChildren();
  const q = $("filter").value.trim().toLowerCase();
  for (const r of rows
    .filter((x) => x.name.toLowerCase().includes(q))
    .slice(0, 200)) {
    const b = document.createElement("button"),
      small = document.createElement("small");
    b.textContent = (r.star ? "★  " : "") + r.name;
    small.textContent =
      "Серия " +
      r.episode +
      " · " +
      Math.floor(r.time / 60) +
      " мин · " +
      (r.status || "В истории");
    b.append(small);
    b.onclick = () => {
      selected = r;
      $("file").click();
    };
    $("rows").append(b);
  }
}
function persist() {
  try {
    localStorage.aniLibrary = JSON.stringify(rows);
  } catch {
    $("libraryStatus").textContent =
      "Хранилище недоступно, список сохранён только на этой странице.";
  }
}
function read(data) {
  if (data.version !== 1 || (!data.library && !data.history && !data.favorites))
    throw Error();
  const map = new Map();
  for (const [key, items] of [
    ["library", data.library],
    ["favorites", data.favorites],
    ["history", data.history],
  ]) {
    for (const [id, r] of Object.entries(items || {})) {
      const a = key === "favorites" ? r : r?.anime,
        name = a?.russian || a?.name;
      if (typeof name !== "string") continue;
      const old = map.get(id) || {
        name: name.slice(0, 220),
        episode: 1,
        time: 0,
      };
      if (key === "favorites") old.star = true;
      if (key === "history") {
        old.episode = Number(r.episode) || 1;
        old.time = Math.max(0, Number(r.time) || 0);
        old.updated = Number(r.updated) || 0;
      }
      if (key === "library" && typeof r.status === "string")
        old.status = r.status.slice(0, 80);
      map.set(id, old);
    }
  }
  rows = [...map.values()].sort((x, y) => (y.updated || 0) - (x.updated || 0));
  render();
  persist();
  $("libraryStatus").textContent =
    "Тайтлов на устройстве — " +
    rows.length +
    ". Выберите тайтл, затем свой файл для продолжения.";
}
$("forget").onclick = () => {
  rows = [];
  selected = null;
  persist();
  render();
  $("libraryStatus").textContent = "Список очищен";
};
$("filter").oninput = render;
render();
$("backup").onchange = async () => {
  const file = $("backup").files[0];
  if (!file) return;
  $("backup").value = "";
  $("unlock").hidden = true;
  pendingFile = null;
  try {
    if (file.size > 53000000) throw Error();
    if (file.name.endsWith(".anikai")) {
      if (!crypto.subtle) {
        $("libraryStatus").textContent =
          "Для расшифровки откройте приложение через HTTPS или localhost.";
        return;
      }
      pendingFile = file;
      $("unlock").hidden = false;
      return;
    }
    read(JSON.parse(await file.text()));
  } catch {
    $("libraryStatus").textContent = "Проверьте размер и формат копии ANIKAI.";
  }
};
$("decrypt").onclick = async () => {
  try {
    const raw = new Uint8Array(await pendingFile.arrayBuffer()),
      enc = new TextEncoder(),
      sub = crypto.subtle;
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
    read(JSON.parse(new TextDecoder().decode(plain)).data);
    pendingFile = null;
    $("unlock").hidden = true;
  } catch {
    $("libraryStatus").textContent = "Проверьте пароль и целостность копии.";
  } finally {
    $("pass").value = "";
  }
};
async function request(command) {
  const r = await fetch(command ? "/cmd" : "/sync", {
    method: command ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token },
    body: command ? JSON.stringify(command) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(4500),
  });
  if (!r.ok) throw Error();
  return command ? null : r.json();
}
async function send(data) {
  try {
    await request(data);
    return true;
  } catch {
    info.textContent = "Команда не принята. Повторите ещё раз.";
    return false;
  }
}
const player = window.createRoomPlayer(video, {
  send: (cmd, extra) => send({ cmd, ...extra }),
  play: () =>
    video.play().catch((e) => {
      if (e.name === "NotAllowedError")
        info.textContent = "Нажмите воспроизведение на телефоне.";
    }),
  available: () => !!token && joined && online,
  copy: () => true,
});
$("send").onsubmit = (e) => {
  e.preventDefault();
  send({ cmd: "chat", name: $("name").value, text: $("text").value });
  $("text").value = "";
};
async function sync() {
  if (busy || !token) return;
  busy = true;
  try {
    const checkpoint = player.checkpoint(),
      started = performance.now();
    const r = await request();
    if (!token) return;
    online = true;
    last = r;
    $("status").textContent = "В комнате";
    $("chat").hidden = false;
    $("episode").textContent =
      "СЕРИЯ " +
      (r.episode || 1) +
      "   •   " +
      Math.floor((r.time || 0) / 60) +
      " МИН";
    $("title").textContent = r.title || "Кинозал";
    $("join").hidden = joined;
    $("leave").hidden = false;
    if (!joined)
      info.textContent = r.shared
        ? "Ведущий открыл доступ к видео. Нажмите «Смотреть вместе»."
        : "Выберите свою копию серии для синхронного просмотра.";
    if (chat !== JSON.stringify(r.chat)) {
      chat = JSON.stringify(r.chat);
      $("messages").replaceChildren();
      for (const m of r.chat) {
        const p = document.createElement("p");
        p.textContent = m.name + " · " + m.text;
        $("messages").append(p);
      }
      $("messages").scrollTop = $("messages").scrollHeight;
    }
    player.update(r, r.control, checkpoint, performance.now() - started);
    if (joined)
      info.textContent = r.paused
        ? "В комнате пауза."
        : "В комнате идёт просмотр.";
  } catch {
    online = false;
    player.offline();
    $("status").textContent = "Связь прервана";
    if (joined) video.pause();
  } finally {
    busy = false;
  }
}
$("join").onclick = () => {
  if (!local && !last.shared) {
    $("file").click();
    return;
  }
  if (!local) video.src = "/media";
  joined = true;
  $("join").hidden = true;
  info.textContent = "Плеер следует за ведущим.";
  player.update(last, last.control);
};
$("leave").onclick = () => {
  token = "";
  clearInterval(timer);
  player.dispose();
  video.pause();
  location.reload();
};
$("file").onchange = () => {
  const f = $("file").files[0];
  if (!f) return;
  if (local) URL.revokeObjectURL(local);
  local = URL.createObjectURL(f);
  video.src = local;
  $("file").value = "";
  if (token) {
    $("join").click();
    return;
  }
  const row = selected;
  selected = null;
  $("title").textContent = row?.name || f.name;
  video.onloadedmetadata = () => {
    if (row?.time && row.time < video.duration) video.currentTime = row.time;
  };
  video.ontimeupdate = () => {
    if (
      row &&
      rows.includes(row) &&
      Math.abs(video.currentTime - row.time) > 3
    ) {
      row.time = video.currentTime;
      row.updated = Date.now();
      persist();
    }
  };
  video.onpause = render;
  video.play().catch(() => {});
};
if (token) {
  sync();
  timer = setInterval(sync, 900);
}
