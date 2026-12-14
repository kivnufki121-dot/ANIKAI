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
  const stopped = () =>
    suspended || privatePause || (pending?.paused ?? !!view?.paused);
  function render() {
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
      if (Math.abs(video.currentTime - view.time) > (view.paused ? 0.1 : 0.85))
        video.currentTime = view.time;
      video.playbackRate = view.speed || 1;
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
  function command(cmd) {
    if (!allowed || !view || suspended) return;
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
      if (!allowed || suspended || (toggle && pending !== intent)) return;
      const ok = await send(cmd);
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
    if (pending) {
      finish();
      render();
    }
    if (view && available()) video.pause();
  }
  function resume() {
    suspended = false;
    follow();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
    else resume();
  });
  return {
    follow,
    stopped,
    suspend,
    resume,
    // Only polls started after the server accepted the command may confirm it.
    checkpoint: () => (pending?.accepted ? pending : null),
    update(snapshot, control, checkpoint) {
      view = snapshot;
      if (allowed !== !!control) {
        allowed = !!control;
        finish();
      }
      if (pending && pending === checkpoint && pending.paused === !!view.paused)
        finish();
      render();
      follow();
    },
  };
};
