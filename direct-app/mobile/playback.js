"use strict";
// Both the Wi-Fi player and the Internet viewer use native media controls.
// Reflect room state without sending the resulting play/pause events back.
window.createRoomPlayer = function (video, { send, play, available, copy }) {
  const rights = document.getElementById("rights"),
    controls = document.getElementById("controls"),
    personal = document.getElementById("personal");
  let view = null,
    allowed = false,
    privatePause = false,
    suspended = false,
    pending = null,
    timer,
    error = "",
    queue = Promise.resolve(),
    nextSend = 0;
  const timeline = document.getElementById("roomTimeline"),
    seek = document.getElementById("roomSeek"),
    audio = document.getElementById("roomAudio"),
    tracks = document.getElementById("roomTracks");
  let sampled = 0,
    drag = null,
    seeking = null,
    trackKey = "",
    disconnected = false;
  function roomSyncRate(drift, speed = 1) {
    const base = Number.isFinite(speed) ? Math.min(4, Math.max(0.25, speed)) : 1;
    if (!Number.isFinite(drift)) return base;
    return Math.min(4, Math.max(0.25, base + Math.min(0.08, Math.max(-0.08, drift * 0.12))));
  }
  function clock(t) {
    t = Math.max(0, Math.floor(t));
    const pad = (n) => String(n).padStart(2, "0");
    return (
      (t >= 3600
        ? Math.floor(t / 3600) + ":" + pad(Math.floor(t / 60) % 60)
        : Math.floor(t / 60)) +
      ":" +
      pad(t % 60)
    );
  }
  function position() {
    // Limit extrapolation if the host stalls or a poll is late.
    const delta =
      view.paused || disconnected
        ? 0
        : Math.min(2.5, (performance.now() - sampled) / 1000);
    return Math.min(
      view.duration || Infinity,
      (view.time || 0) + delta * (view.speed || 1),
    );
  }
  function drawTime() {
    if (!view || timeline.hidden) return;
    if (seeking && performance.now() > seeking.until) seeking = null;
    const t =
      drag === null ? (seeking?.target.time ?? position()) : Number(seek.value);
    if (drag === null) seek.value = String(Math.floor(t));
    const label = clock(t);
    document.getElementById("roomPosition").textContent = label;
    document.getElementById("roomDuration").textContent = clock(view.duration);
    document.getElementById("roomClock").textContent =
      drag !== null
        ? "Перемотать всем"
        : seeking
          ? "Перематываем…"
          : (view.paused ? "Пауза" : "У ведущего") +
            (view.speed && view.speed !== 1 ? " · " + view.speed + "×" : "");
    seek.setAttribute("aria-valuetext", label + " из " + clock(view.duration));
  }
  const clockTimer = setInterval(drawTime, 400);
  function canVoice() {
    return !!view?.voiceControl && !copy() && !disconnected && !suspended;
  }
  function refresh() {
    if (!view) return;
    timeline.hidden = !(view.media && view.duration >= 1);
    seek.disabled = timeline.hidden || !allowed || suspended || disconnected;
    if (seek.disabled || drag !== view.media) drag = null;
    if (seek.disabled || seeking?.target.media !== view.media) seeking = null;
    if (!timeline.hidden) seek.max = String(Math.floor(view.duration));
    drawTime();
    if (!audio) return;
    audio.hidden = copy() || !(view.tracks?.length > 1);
    if (audio.hidden) return;
    const key = JSON.stringify([view.media, view.tracks]);
    if (key !== trackKey) {
      trackKey = key;
      const media = view.media;
      tracks.replaceChildren(
        ...view.tracks.map((label, track) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent =
            label +
            (view.tracks.indexOf(label) !== view.tracks.lastIndexOf(label)
              ? " · " + (track + 1)
              : "");
          b.onclick = () => command("voice", { media, track });
          return b;
        }),
      );
    }
    const change = canVoice();
    document.getElementById("roomAudioScope").textContent = change
      ? "Для всех"
      : "Выбирает ведущий";
    [...tracks.children].forEach((b, i) => {
      b.disabled = !change;
      b.setAttribute("aria-pressed", String(i === view.track));
    });
  }
  seek.oninput = () => {
    if (!view || seek.disabled) return;
    drag = view.media;
    drawTime();
  };
  seek.onchange = () => {
    if (drag !== null && !seek.disabled) {
      // Keep the thumb at the last requested point while a poll is in flight.
      // Rapid keyboard nudges must accumulate even over a slow connection.
      const target = { time: Number(seek.value), media: drag };
      seeking = { target, until: performance.now() + 5000 };
      command("seek", target);
    }
    drag = null;
    drawTime();
  };
  seek.onpointercancel = seek.onblur = () => {
    drag = null;
    drawTime();
  };
  const stopped = () =>
    suspended || privatePause || (pending?.paused ?? !!view?.paused);
  function render() {
    refresh();
    controls.hidden = !allowed;
    personal.hidden = allowed || !available();
    personal.disabled = !privatePause && !!view?.paused;
    personal.textContent = privatePause
      ? "Вернуться к просмотру"
      : "Пауза у меня";
    rights.hidden = false;
    rights.textContent =
      error ||
      (pending
        ? "Ждём подтверждения от ведущего…"
        : privatePause
          ? "Пауза только у вас. При возврате вы догоните комнату."
          : allowed
            ? "Пауза на видео действует для всех."
            : "Общим просмотром управляет ведущий. Пауза на видео действует только у вас.");
  }
  function follow() {
    if (!view || !available()) return;
    if (
      copy() &&
      !privatePause &&
      !suspended &&
      !pending &&
      video.readyState >= 1
    ) {
      const target = position();
      const drift = target - video.currentTime,
        speed = view.speed || 1;
      if (Math.abs(drift) > (view.paused ? 0.1 : 0.65))
        video.currentTime = target;
      video.playbackRate = view.paused ? speed : roomSyncRate(drift, speed);
    }
    if (stopped()) {
      if (!video.paused) video.pause();
    } else if (video.paused && !video.ended) play();
  }
  function finish(message = "") {
    clearTimeout(timer);
    pending = null;
    error = message;
  }
  function command(cmd, extra) {
    const valid = () =>
      view &&
      !suspended &&
      !disconnected &&
      (!extra || extra.media === view.media) &&
      (cmd === "voice" ? canVoice() : allowed);
    if (!valid()) return;
    const toggle = cmd === "play" || cmd === "pause";
    const intent = { paused: cmd === "pause", accepted: false };
    if (toggle) {
      privatePause = false;
      finish();
      pending = intent;
      render();
      follow();
    }
    // Serialize taps, including alternating play/pause on a slow connection.
    queue = queue.then(async () => {
      const ms = nextSend - Date.now();
      if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
      if (
        !valid() ||
        (toggle && pending !== intent) ||
        (cmd === "seek" && seeking?.target !== extra)
      )
        return;
      const ok = await send(cmd, extra);
      if (cmd === "seek" && seeking?.target === extra) {
        if (ok) seeking.accepted = true;
        else seeking = null;
      }
      if (extra && valid()) {
        error = ok
          ? ""
          : "Команда не принята. Проверьте права и попробуйте ещё раз.";
        render();
      }
      nextSend = Date.now() + 200;
      if (!toggle || pending !== intent) return;
      if (ok) {
        intent.accepted = true;
        timer = setTimeout(() => {
          finish("Ведущий не подтвердил команду. Повторите попытку.");
          render();
          follow();
        }, 6000);
      } else {
        finish("Не удалось изменить воспроизведение в комнате.");
        render();
        follow();
      }
    });
  }
  function local(paused) {
    privatePause = paused;
    error = "";
    render();
    follow();
  }
  function nativeChange(event) {
    if (
      !view ||
      suspended ||
      !available() ||
      video.ended ||
      video.error ||
      !video.readyState ||
      video.paused !== (event.type === "pause") ||
      video.paused === stopped()
    )
      return;
    if (allowed && !privatePause) command(event.type);
    else local(video.paused);
  }
  video.addEventListener("pause", nativeChange);
  video.addEventListener("play", nativeChange);
  video.addEventListener("loadedmetadata", follow);
  personal.onclick = () => local(!privatePause);
  for (const b of controls.querySelectorAll("[data-cmd]"))
    b.onclick = () => command(b.dataset.cmd);
  function suspend() {
    suspended = true;
    refresh();
    if (pending) {
      finish();
      render();
    }
    if (view && available()) video.pause();
  }
  function resume() {
    suspended = false;
    refresh();
    follow();
  }
  function visibility() {
    if (document.hidden) suspend();
    else resume();
  }
  document.addEventListener("visibilitychange", visibility);
  return {
    follow,
    refresh,
    offline() {
      disconnected = true;
      finish("Ждём восстановления связи…");
      render();
    },
    dispose() {
      disconnected = true;
      view = null;
      finish();
      clearInterval(clockTimer);
      document.removeEventListener("visibilitychange", visibility);
      video.removeEventListener("pause", nativeChange);
      video.removeEventListener("play", nativeChange);
      video.removeEventListener("loadedmetadata", follow);
      tracks?.replaceChildren();
    },
    stopped,
    suspend,
    resume,
    // Only polls started after the server accepted the command may confirm it.
    checkpoint: () => ({
      toggle: pending?.accepted ? pending : null,
      seek: seeking?.accepted ? seeking : null,
    }),
    update(snapshot, control, checkpoint, rtt = 0) {
      if (disconnected || (view && view.media !== snapshot.media)) finish();
      disconnected = false;
      sampled =
        performance.now() -
        Math.min(1500, Math.max(0, snapshot.age || 0)) -
        Math.min(400, Math.max(0, rtt / 2));
      view = snapshot;
      if (allowed !== !!control) {
        allowed = !!control;
        finish();
      }
      if (seeking && seeking === checkpoint?.seek) {
        const diff = view.time - seeking.target.time;
        if (
          Math.abs(diff) < 0.2 ||
          (!view.paused && diff >= 0 && diff < 4 * (view.speed || 1))
        )
          seeking = null;
      }
      if (
        pending &&
        pending === checkpoint?.toggle &&
        pending.paused === !!view.paused
      )
        finish();
      render();
      follow();
    },
  };
};
