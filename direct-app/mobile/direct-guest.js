"use strict";
// Loaded with the bundled room player. No URL parameter or external scripts.
const tools = pairTools(),
  $ = (id) => document.getElementById(id),
  video = $("video");
let peer = null,
  channel = null,
  attempt = null,
  session = false,
  player = null,
  timer,
  deadline,
  lastChat = "",
  lastReaction = "",
  live = false,
  microphone = null,
  microphoneSender = null,
  microphoneMuted = false;
let reactionsHidden = false;
$("hideReactions").onclick = () => {
  reactionsHidden = !reactionsHidden;
  $("hideReactions").setAttribute("aria-pressed", String(reactionsHidden));
  $("hideReactions").textContent = reactionsHidden ? "Показывать реакции" : "Скрыть реакции";
  $("reactionStatus").hidden = reactionsHidden;
};
function status(text) {
  $("directStatus").textContent = text;
}
function leave(reason = "Соединение закрыто. Для входа нужен новый код.") {
  attempt?.abort();
  stopMicrophone();
  attempt = null;
  clearTimeout(timer);
  clearTimeout(deadline);
  tools.send(channel, { cmd: "leave" });
  session = live = false;
  player?.dispose();
  player = null;
  const old = peer;
  peer = channel = null;
  old?.close();
  video.pause();
  video.srcObject = null;
  video.muted = false;
  $("session").hidden = $("answerBox").hidden = $("listen").hidden = true;
  $("lobby").hidden = false;
  $("messages").replaceChildren();
  lastChat = "";
  for (const id of ["pairInput", "answer", "text"]) $(id).value = "";
  $("error").textContent = $("title").textContent = "";
  $("state").textContent = "По коду";
  $("joinForm").hidden = false;
  $("join").disabled = false;
  $("cancel").hidden = true;
  status(reason);
}
function stopMicrophone() {
  if (microphone) for (const track of microphone.getTracks()) track.stop();
  microphone = null;
  microphoneSender?.replaceTrack(null).catch(() => {});
  microphoneSender = null;
  microphoneMuted = false;
  $("microphone").hidden = true;
  $("muteMicrophone").hidden = true;
  $("microphone").textContent = "Включить микрофон";
}
$("cancel").onclick = $("leave").onclick = () => leave();
window.addEventListener("pagehide", () => leave());
function startMedia() {
  if (!session || !live || player?.stopped()) return;
  video.play().catch((e) => {
    if (!session || e.name !== "NotAllowedError" || player.stopped()) return;
    video.muted = true;
    $("listen").hidden = false;
    video.play().catch(() => {});
  });
}
$("listen").onclick = async () => {
  video.muted = false;
  try {
    if (!player.stopped()) await video.play();
    $("listen").hidden = true;
  } catch {
    $("error").textContent = "Нажмите кнопку воспроизведения на видео.";
  }
};
$("microphone").onclick = async () => {
  if (!microphoneSender || microphone) return;
  try {
    microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    await microphoneSender.replaceTrack(microphone.getAudioTracks()[0]);
    $("microphone").textContent = "Выключить микрофон";
    $("muteMicrophone").hidden = false;
  } catch {
    microphone = null;
    $("error").textContent = "Не удалось включить микрофон. Проверьте разрешение браузера.";
  }
};
$("muteMicrophone").onclick = () => {
  const track = microphone?.getAudioTracks()[0];
  if (!track) return;
  microphoneMuted = !microphoneMuted;
  track.enabled = !microphoneMuted;
  $("muteMicrophone").textContent = microphoneMuted
    ? "Включить звук микрофона"
    : "Выключить микрофон";
};
$("send").onsubmit = (e) => {
  e.preventDefault();
  const text = $("text");
  if (!text.value.trim()) return;
  if (tools.send(channel, { cmd: "chat", text: text.value.slice(0, 240) }))
    text.value = "";
  else $("error").textContent = "Нет связи с ведущим.";
};
function display(data) {
  const v = data?.view;
  if (
    !v ||
    !Number.isFinite(v.time) ||
    !Number.isFinite(v.speed) ||
    !Number.isFinite(v.duration) ||
    typeof v.paused !== "boolean" ||
    !Array.isArray(v.tracks) ||
    v.tracks.length > 32 ||
    v.tracks.some((x) => typeof x !== "string" || x.length > 40) ||
    !Array.isArray(data.chat) ||
    data.chat.length > 25
  )
    return;
  $("title").textContent = tools.clean(v.title, 160);
  $("episode").textContent = "СЕРИЯ " + (Number(v.episode) || 1);
  $("state").textContent = v.paused ? "Пауза" : "В эфире";
  $("info").textContent = v.paused
    ? "В комнате пауза."
    : "В комнате идёт просмотр.";
  const messages = JSON.stringify(data.chat);
  const recent = Array.isArray(data.reactions) ? data.reactions.at(-1) : null;
  if (recent && JSON.stringify(recent) !== lastReaction) {
    lastReaction = JSON.stringify(recent);
    if (!reactionsHidden) $("reactionStatus").textContent = (recent.name || "Гость") + " " + recent.emoji;
  }
  if (messages !== lastChat) {
    lastChat = messages;
    const box = $("messages");
    box.replaceChildren(
      ...data.chat.map((m) => {
        const p = document.createElement("p"),
          b = document.createElement("b");
        b.textContent = tools.clean(m?.name, 24);
        p.append(b, document.createTextNode(tools.clean(m?.text, 240)));
        return p;
      }),
    );
    box.scrollTop = box.scrollHeight;
  }
  player.update(v, data.control === true, player.checkpoint());
}
document.querySelectorAll("[data-reaction]").forEach((b) =>
  b.addEventListener("click", () => tools.send(channel, { cmd: "reaction", emoji: b.dataset.reaction })),
);
function attach(pc, dc) {
  const valid = () => pc === peer && dc === channel;
  dc.onopen = () => {
    if (!valid()) return;
    session = live = true;
    clearTimeout(deadline);
    $("answer").value = "";
    $("session").hidden = false;
    $("lobby").hidden = true;
    $("count").textContent = "Один на один";
    $("state").textContent = "Подключено";
    $("info").textContent = "Ждём видео…";
    player = window.roomPlayer = window.createRoomPlayer(video, {
      send: async (cmd, params) => tools.send(dc, { cmd, ...params }),
      play: startMedia,
      available: () =>
        session &&
        live &&
        valid() &&
        !!video.srcObject?.getVideoTracks().length,
      copy: () => false,
    });
  };
  dc.onmessage = ({ data }) => {
    if (valid() && session) display(tools.parse(data, 32000));
  };
  dc.onclose = () => {
    if (valid()) leave("Ведущий закрыл комнату или связь прервалась.");
  };
}
$("copyAnswer").onclick = async () => {
  const copied = await tools.copy($("answer"));
  if (!session)
    status(
      copied
        ? "Скопировано. Отправьте ответ ведущему и оставьте экран открытым."
        : "Ответ выделен. Скопируйте его и отправьте ведущему.",
    );
};
$("joinForm").onsubmit = async (e) => {
  e.preventDefault();
  if (attempt) return;
  const run = (attempt = new AbortController());
  const valid = () => run === attempt;
  $("join").disabled = true;
  $("cancel").hidden = false;
  status("Проверяем код…");
  try {
    const code = await tools.decode($("pairInput").value, "offer");
    if (!valid()) return;
    const pc = (peer = new RTCPeerConnection({
      bundlePolicy: "max-bundle",
      iceServers: [
        {
          urls: [
            "stun:stun.cloudflare.com:3478",
            "stun:stun.l.google.com:19302",
          ],
        },
      ],
    }));
    const stream = new MediaStream();
    video.srcObject = stream;
    pc.ontrack = ({ track }) => {
      if (!valid()) return;
      stream.addTrack(track);
      track.onunmute = () => {
        if (valid()) player?.follow();
      };
      player?.follow();
    };
    pc.ondatachannel = ({ channel: dc }) => {
      if (!valid() || channel || dc.label !== "anikai-1") {
        dc.close();
        return;
      }
      channel = dc;
      attach(pc, dc);
    };
    pc.onconnectionstatechange = () => {
      if (!valid()) return;
      if (pc.connectionState === "failed")
        leave(
          "Нет прямой связи. Попробуйте другую сеть или попросите ведущего настроить TURN.",
        );
      else if (pc.connectionState === "disconnected") {
        live = false;
        $("state").textContent = "Нет связи";
        player?.offline();
        video.pause();
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (valid()) leave("Связь прервалась. Запросите новый код.");
        }, 25000);
      } else if (pc.connectionState === "connected") {
        live = true;
        clearTimeout(timer);
      }
    };
    status("Создаём ответ…");
    await pc.setRemoteDescription(code.description);
    const voice = pc.getTransceivers().find(
      (tx) => tx.receiver?.track?.kind === "audio" && tx.direction === "recvonly",
    );
    if (voice) {
      voice.setDirection("sendonly");
      microphoneSender = voice.sender;
      $("microphone").hidden = false;
    }
    const reply = await tools.local(pc, await pc.createAnswer(), run.signal);
    const text = await tools.encode(reply, code.key, code.until);
    if (!valid()) return;
    if (Date.now() > code.until) throw Error("Код истёк. Запросите новый.");
    $("pairInput").value = "";
    $("joinForm").hidden = true;
    $("answerBox").hidden = false;
    $("answer").value = text;
    $("state").textContent = "Ждём ведущего";
    status(
      "Отправьте этот ответ ведущему. Оставьте экран открытым до подключения.",
    );
    deadline = setTimeout(
      () => {
        if (valid()) leave("Код истёк. Запросите новый у ведущего.");
      },
      code.until - Date.now() + 12000,
    );
  } catch (e) {
    if (valid())
      leave(
        e.name === "Error" &&
          /^(Код|Нет сетевого|Срок|Обновите)/.test(e.message)
          ? e.message
          : "Не удалось подключиться. Проверьте код и обновите браузер или Android System WebView.",
      );
  }
};
