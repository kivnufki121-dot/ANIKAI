export function setupSystem(ctx) {
  const { $, api, state, video } = ctx,
    p = state().settings,
    out = $("releaseResult");
  const options = ["gamepadOpt", "discordOpt", "discordApp"];
  let activePresence = false;
  async function presence() {
    if (!api?.discord || (!p.discordOpt && !activePresence)) return;
    activePresence = !!p.discordOpt;
    const { current, episode } = state();
    try {
      await api.discord(
        p.discordOpt ? p.discordApp || "" : "",
        !video.paused && current && !current.demo ? ctx.title(current) : null,
        episode,
      );
      $("integrationInfo").textContent =
        p.discordOpt && !p.discordApp ? "Нужен числовой Application ID." : "";
    } catch {
      $("integrationInfo").textContent =
        "Проверьте настройки Discord в Windows.";
    }
  }
  for (const key of options) {
    const field = key === "discordApp" ? "value" : "checked";
    $(key)[field] = p[key] || (field === "value" ? "" : false);
    $(key).onchange = () => {
      p[key] = $(key)[field];
      ctx.save();
      presence();
    };
  }
  video.addEventListener("playing", presence);
  video.addEventListener("pause", presence);
  let last = [];
  const check = () => {
    if (
      !p.gamepadOpt ||
      !document.hasFocus() ||
      document.querySelector("dialog[open]") ||
      state().view !== "detail"
    )
      return;
    const game = Array.from(navigator.getGamepads?.() || []).find(
      (x) => x?.mapping === "standard",
    );
    if (!game) {
      last = [];
      return;
    }
    const keys = game.buttons.map((x) => x.pressed),
      down = (k) => keys[k] && !last[k];
    if (down(0)) video.paused ? video.play().catch(() => {}) : video.pause();
    if (down(1)) $("back").click();
    if (down(4) || down(5)) ctx.stepEpisode(down(4) ? -1 : 1, true);
    if (down(14) || down(15))
      video.currentTime = Math.max(
        0,
        video.currentTime + (down(14) ? -10 : 10),
      );
    if (down(12) || down(13))
      video.volume = Math.min(
        1,
        Math.max(0, video.volume + (down(12) ? 0.05 : -0.05)),
      );
    last = keys;
  };
  let poll;
  function toggle() {
    clearInterval(poll);
    if (p.gamepadOpt) poll = setInterval(check, 85);
  }
  $("gamepadOpt").addEventListener("change", toggle);
  toggle();
  $("releasesBrowser").onclick = () =>
    api?.versions
      ? api.versions("open")
      : window.open(
          "https://github.com/kivnufki121-dot/ANIKAI/releases",
          "_blank",
          "noopener",
        );
  $("releasesList").onclick = async () => {
    $("versionManage").hidden = true;
    $("releasesList").disabled = true;
    out.textContent = "Проверяем версии…";
    try {
      const rows = await api.versions("list", $("preReleases").checked);
      $("versions").replaceChildren(
        ...rows.map(
          (r) =>
            new Option(
              r.tag +
                (r.change > 0
                  ? " · обновить"
                  : r.change < 0
                    ? " · предыдущая"
                    : " · установлена"),
              r.tag,
            ),
        ),
      );
      $("versionManage").hidden = !rows.length;
      out.textContent = rows.length
        ? "Выберите версию. Перед сменой сохраните копию медиатеки."
        : "Нет доступных версий.";
    } catch {
      out.textContent =
        "Откройте релизы в браузере или проверьте вход в GitHub CLI.";
    } finally {
      $("releasesList").disabled = false;
    }
  };
  $("preReleases").onchange = () => ($("versionManage").hidden = true);
  $("downloadUpdate").onclick = async () => {
    $("downloadUpdate").disabled = true;
    out.textContent = "Получение и проверка файла…";
    try {
      out.textContent = (await api.versions("get", $("versions").value))
        ? "SHA-256 совпадает. Закройте ANIKAI и запустите EXE из Проводника."
        : "Отменено.";
    } catch {
      out.textContent =
        "Не удалось загрузить или проверить файл. Воспользуйтесь страницей релизов.";
    } finally {
      $("downloadUpdate").disabled = false;
    }
  };
  return {};
}
