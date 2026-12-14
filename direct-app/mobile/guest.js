"use strict";
const $ = (id) => document.getElementById(id),
  video = $("video"),
  info = $("info");
let invite = location.hash.slice(1),
  key = "",
  done = false,
  local = null,
  view = null,
  peer = null,
  rev = 0,
  offset = 0;
let joined = false,
  errors = 0,
  lastChat = "",
  online = false,
  live = false,
  retries = 0,
  pausedByHost = false;
history.replaceState(null, "", location.pathname);
async function request(data, auth = key, leaving = false) {
  const r = await fetch("/room", {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    keepalive: leaving,
    headers: {
      Authorization: "Bearer " + auth,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    signal:
      typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(8000)
        : undefined,
  });
  if (!r.ok)
    throw Object.assign(Error("Соединение недоступно"), { status: r.status });
  return r.status === 204 ? null : r.json();
}
function clearPeer() {
  const old = peer;
  peer = null;
  old?.close();
  if (video.srcObject) video.srcObject = null;
}
function leave(
  notify = true,
  reason = "Вы вышли из комнаты. Чтобы вернуться, откройте приглашение.",
) {
  if (done) return;
  done = true;
  if (notify && key) request({ cmd: "leave" }, key, true).catch(() => {});
  clearPeer();
  video.pause();
  video.removeAttribute("src");
  video.load();
  if (local) URL.revokeObjectURL(local);
  local = null;
  invite = key = "";
  $("session").hidden = true;
  $("lobby").hidden = false;
  $("messages").replaceChildren();
  $("title").textContent = "";
  $("state").textContent = "Отключено";
  document.querySelector("#lobby h1").textContent = "Просмотр завершён";
  $("intro").textContent = reason;
  for (const id of ["joinForm", "privacy", "cancel"]) $(id).hidden = true;
}
$("cancel").onclick = $("leave").onclick = () => leave();
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) leave();
});
function play() {
  if (done || !joined) return;
  video.play().catch(() => {
    if (done) return;
    video.muted = true;
    $("listen").hidden = false;
    video.play().catch(() => {
      $("listen").textContent = "Начать просмотр";
    });
  });
}
$("listen").onclick = async () => {
  try {
    video.muted = false;
    await video.play();
    $("listen").hidden = true;
  } catch {
    $("listen").hidden = false;
    info.textContent = "Нажмите кнопку воспроизведения на видео.";
  }
};
function failed() {
  if (!peer || local || done) return;
  $("state").textContent = "Нет видеосвязи";
  $("retry").hidden = false;
  info.textContent =
    "Не удалось соединить плееры. Повторите попытку, выберите свою копию серии или попросите ведущего настроить TURN.";
}
async function connect(signal) {
  clearPeer();
  rev = signal.rev;
  offset = 0;
  if (!window.RTCPeerConnection) {
    $("retry").hidden = false;
    info.textContent =
      "Откройте ссылку в актуальном браузере с поддержкой WebRTC или выберите свою копию серии.";
    return;
  }
  const pc = (peer = new RTCPeerConnection({
    iceServers: [
      {
        urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"],
      },
    ],
    bundlePolicy: "max-bundle",
  }));
  const stream = new MediaStream();
  video.srcObject = stream;
  const valid = () => !done && !local && pc === peer;
  const timeout = setTimeout(() => {
    if (valid() && pc.connectionState !== "connected") failed();
  }, 18000);
  pc.ontrack = ({ track }) => {
    if (!valid()) return;
    stream.addTrack(track);
    track.onunmute = () => {
      if (valid()) play();
    };
    if (track.kind === "video") play();
  };
  pc.onconnectionstatechange = () => {
    if (!valid()) return;
    if (pc.connectionState === "connected") {
      clearTimeout(timeout);
      retries = 0;
      $("retry").hidden = true;
      play();
    }
    if (["failed", "disconnected"].includes(pc.connectionState)) {
      failed();
      if (retries < 2)
        setTimeout(() => {
          if (valid() && pc.connectionState !== "connected") {
            retries++;
            retry();
          }
        }, 6500);
    }
  };
  pc.onicecandidate = ({ candidate: c }) => {
    if (c && valid())
      request({ cmd: "ice", rev: signal.rev, value: c.toJSON() }).catch(
        () => {},
      );
  };
  try {
    await pc.setRemoteDescription(signal.offer);
    if (!valid()) return;
    await pc.setLocalDescription(await pc.createAnswer());
    if (!valid()) return;
    await request({
      cmd: "answer",
      rev: signal.rev,
      value: pc.localDescription.toJSON(),
    });
  } catch {
    if (valid()) failed();
  }
}
async function retry() {
  if (done || !live) return;
  if (local) {
    URL.revokeObjectURL(local);
    local = null;
    video.removeAttribute("src");
    video.load();
  }
  clearPeer();
  $("retry").hidden = true;
  $("state").textContent = "Подключаемся…";
  info.textContent = "Восстанавливаем соединение с ведущим…";
  try {
    await request({ cmd: "retry" });
  } catch {
    $("retry").hidden = false;
    info.textContent = "Повторите через несколько секунд.";
  }
}
$("retry").onclick = retry;
async function syncPeer(s) {
  if (!s || done || local) return;
  if (s.offer && s.rev !== rev) await connect(s);
  if (!peer || peer.signalingState === "closed" || rev !== s.rev) return;
  for (const c of s.candidates) {
    try {
      await peer.addIceCandidate(c);
    } catch {}
    offset++;
  }
}
function clock(n) {
  return Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
}
function follow() {
  if (!local || !view || video.readyState < 1) return;
  if (Math.abs(video.currentTime - view.time) > (view.paused ? 0.12 : 0.85))
    video.currentTime = view.time;
  video.playbackRate = view.speed || 1;
  if (view.paused) video.pause();
  else if (video.paused) play();
}
$("file").onchange = () => {
  const f = $("file").files[0];
  if (!f) return;
  clearPeer();
  if (local) URL.revokeObjectURL(local);
  local = URL.createObjectURL(f);
  video.src = local;
  $("file").value = "";
  video.onloadedmetadata = follow;
  $("retry").hidden = !live;
  $("retry").textContent = "Вернуться в эфир";
  play();
};
function display(data) {
  const messages = JSON.stringify(data.chat);
  if (lastChat !== messages) {
    lastChat = messages;
    const box = $("messages");
    box.replaceChildren();
    for (const x of data.chat) {
      const p = document.createElement("p"),
        b = document.createElement("b");
      b.textContent = x.name;
      p.append(b, document.createTextNode(x.text));
      box.append(p);
    }
    if (!data.chat.length) box.textContent = "Напишите первое сообщение.";
    box.scrollTop = box.scrollHeight;
  }
  view = data.view;
  live = data.live;
  $("count").textContent = "Зрителей · " + data.count;
  $("episode").textContent =
    "СЕРИЯ " + (view.episode || 1) + "   •   " + clock(view.time || 0);
  $("title").textContent = view.title || "Кинозал";
  $("controls").hidden = !data.control;
  const paused = view.paused
    ? "Ведущий поставил на паузу."
    : "Ведущий управляет воспроизведением.";
  if (local || !live) {
    $("state").textContent = "В комнате";
    info.textContent = local
      ? paused
      : "Выберите на устройстве свою копию этой серии для синхронного просмотра.";
    follow();
  } else if (peer?.connectionState === "connected") {
    $("state").textContent = view.paused ? "Пауза" : "В эфире";
    info.textContent = paused;
    if (!view.paused && pausedByHost && video.paused) play();
    pausedByHost = !!view.paused;
  } else if (!$("retry").hidden) {
    $("state").textContent = "Нет видеосвязи";
  } else {
    $("state").textContent = "Подключаемся…";
    info.textContent = "Подключаемся к видео ведущего…";
    $("retry").textContent = "Переподключиться";
  }
}
async function poll() {
  if (done || !key) return;
  let delay = 850;
  try {
    const r = await request({ cmd: "poll", rev, offset });
    if (done) return;
    errors = 0;
    const recovered = joined && !online;
    online = true;
    if (r.pending) {
      $("state").textContent = "Ожидаем входа";
      $("intro").textContent =
        "Заявка отправлена. Ведущий должен подтвердить вход.";
      delay = 1200;
    } else {
      joined = true;
      $("lobby").hidden = true;
      $("session").hidden = false;
      display(r);
      if (
        recovered &&
        !local &&
        peer?.connectionState === "connected" &&
        !r.view.paused
      )
        play();
      if (r.live && !local) await syncPeer(r.signal);
    }
  } catch (e) {
    if (done) return;
    if ([403, 404, 410].includes(e.status))
      return leave(
        false,
        "Вход не подтверждён или комната закрыта. Попросите ведущего прислать новое приглашение.",
      );
    if (++errors >= 6)
      return leave(
        false,
        "Не удалось восстановить связь. Откройте приглашение ещё раз.",
      );
    if (errors >= 2) {
      online = false;
      video.pause();
      $("state").textContent = "Восстанавливаем связь…";
    }
    delay = 1500;
  }
  if (!done) setTimeout(poll, delay);
}
async function action(data) {
  if (!joined || !online) return false;
  try {
    await request(data);
    $("error").textContent = "";
    return true;
  } catch (e) {
    $("error").textContent =
      e.status === 429
        ? "Пожалуйста, чуть медленнее."
        : "Не удалось передать команду.";
    return false;
  }
}
for (const btn of document.querySelectorAll("[data-cmd]"))
  btn.onclick = () => action({ cmd: btn.dataset.cmd });
$("send").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("text").value;
  if (
    text.trim() &&
    (await action({ cmd: "chat", text })) &&
    $("text").value === text
  )
    $("text").value = "";
};
$("joinForm").onsubmit = async (e) => {
  e.preventDefault();
  $("join").disabled = true;
  try {
    const r = await request({ cmd: "join", name: $("name").value }, invite);
    if (done) return;
    key = r.key;
    invite = "";
    $("joinForm").hidden = true;
    $("cancel").hidden = false;
    $("intro").textContent = "Ожидаем подтверждения…";
    poll();
  } catch (e) {
    $("join").disabled = false;
    $("intro").textContent =
      {
        403: "Ссылка недействительна. Попросите новое приглашение.",
        409: "Это имя уже занято. Выберите другое.",
        429: "Комната заполнена. Повторите позже.",
        400: "Выберите другое имя.",
      }[e.status] ||
      "Не удалось войти. Проверьте соединение и повторите попытку.";
  }
};
if (!/^[A-Za-z0-9_-]{32}$/.test(invite))
  leave(false, "Откройте полную ссылку, которую прислал ведущий.");
