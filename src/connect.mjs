export function setupConnect(ctx) {
  const { $, api, state, el, button, video } = ctx;
  const { content, d } = ctx.dialog("connect", "Устройства и облако");
  const room = el("section", "pair-box"),
    cloud = el("section", "pair-box"),
    line = (...items) => {
      const a = el("div", "feature-actions");
      a.append(...items);
      return a;
    };
  const description = (text) => el("p", "sub", text);
  const input = (placeholder, type = "text") => {
    const f = el("input");
    f.type = type;
    f.placeholder = placeholder;
    f.setAttribute("aria-label", placeholder);
    return f;
  };
  function checkbox(title) {
    const f = input(title, "checkbox"),
      label = el("label");
    label.append(f, " " + title);
    return { label, f };
  }
  let session = null,
    timer,
    unread = 0;
  const setup = el("div"),
    active = el("div"),
    status = el("p", "room-status"),
    host = el("select"),
    chat = el("div", "chat-scroll"),
    msg = input("Сообщение для комнаты");
  host.setAttribute("aria-label", "Адрес компьютера");
  msg.maxLength = 240;
  const control = checkbox("Гости могут ставить на паузу и перематывать"),
    share = checkbox("Передавать текущий локальный видеофайл");
  const start = button(
    "Создать комнату",
    async () => {
      start.disabled = true;
      try {
        const s = state(),
          source = s.current?.demo
            ? "demo"
            : s.selectedSource?.url?.match(
                /^anikai-media:\/\/([a-f0-9-]+)\/video$/i,
              )?.[1];
        if (share.f.checked && !source)
          throw Error("Сначала откройте свой локальный файл в плеере.");
        const r = await api.room("start", {
          host: host.value,
          control: control.f.checked,
          share: share.f.checked ? source : false,
        });
        if (r) show(r);
      } catch (e) {
        status.textContent = e.message;
      } finally {
        start.disabled = false;
      }
    },
    "primary",
  );
  setup.append(
    description(
      "Сканируйте QR-код телефоном в той же доверенной сети Wi-Fi. По умолчанию гости выбирают свою копию серии. Ссылка действует до 4 часов. Соединение по HTTP без шифрования.",
    ),
    line(host, start),
    control.label,
    share.label,
  );
  const url = input("Ссылка для подключения"),
    qr = el("img");
  url.readOnly = true;
  url.onclick = () => url.select();
  qr.id = "roomQR";
  qr.alt = "Код подключения к комнате";
  const end = async () => {
    if (session) {
      show(null);
      await api.room("end");
    }
  };
  const send = () => {
    if (msg.value.trim()) {
      api.room("say", msg.value);
      msg.value = "";
    }
  };
  msg.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      send();
    }
  };
  active.append(
    qr,
    url,
    line(
      button("Копировать", async () => {
        url.select();
        try {
          await navigator.clipboard.writeText(url.value);
        } catch {
          document.execCommand("copy");
        }
      }),
      button("Закрыть комнату", end),
    ),
    chat,
    msg,
    button("Отправить", send),
  );
  room.append(el("h3", "", "Смотреть вместе"), status, setup, active);
  active.hidden = true;
  async function broadcast() {
    if (!session) return;
    const s = state();
    const alive = await api
      .room("state", {
        title: s.current ? ctx.title(s.current) : "ANIKAI",
        episode: s.episode,
        time: video.currentTime,
        paused: video.paused || video.ended || video.readyState < 3,
        speed: video.playbackRate,
      })
      .catch(() => false);
    if (!alive) show(null);
  }
  function show(r) {
    session = r;
    clearInterval(timer);
    unread = 0;
    active.hidden = !r;
    setup.hidden = !!r;
    $("watchParty").classList.toggle("connected", !!r);
    $("watchParty").textContent = r ? "Комната открыта" : "Смотреть вместе";
    status.textContent = r
      ? "Комната активна · " +
        (r.shared ? "Общий файл" : "Синхронизация позиции")
      : "";
    if (r) {
      url.value = r.url;
      qr.src = r.qr;
      broadcast();
      timer = setInterval(broadcast, 600);
    } else {
      qr.removeAttribute("src");
      chat.replaceChildren();
      url.value = "";
      share.f.checked = false;
      control.f.checked = false;
    }
  }
  api?.onRoom?.((m) => {
    if (m.cmd === "ended") show(null);
    if (!session) return;
    if (m.cmd === "chat") {
      chat.replaceChildren(
        ...m.chat.map((x) => el("p", "", x.name + " · " + x.text)),
      );
      chat.scrollTop = chat.scrollHeight;
      if (!d.open) {
        $("watchParty").textContent = "Комната · " + ++unread;
        ctx.notice(chat.lastChild.textContent);
      }
    }
    if (!session.control) return;
    if (m.cmd === "pause") video.pause();
    if (m.cmd === "play") video.play().catch(() => {});
    if (m.cmd === "forward" || m.cmd === "back")
      video.currentTime = Math.max(
        0,
        video.currentTime + (m.cmd === "forward" ? 10 : -10),
      );
  });
  const pass = input("Пароль от 12 символов", "password"),
    chosen = el("p", "sub"),
    report = el("p", "sub"),
    actions = el("div", "feature-actions");
  pass.maxLength = 256;
  pass.autocomplete = "off";
  actions.hidden = true;
  report.setAttribute("role", "status");
  const choose = button("Выбрать папку", async () => {
    try {
      const r = await api.cloud("choose");
      if (!r) return;
      chosen.textContent =
        r.name + (r.exists ? " · найдена копия" : " · новая папка");
      actions.hidden = false;
      report.textContent = "";
    } catch (e) {
      report.textContent = e.message;
    }
  });
  async function transfer(action) {
    if (pass.value.length < 12) {
      report.textContent =
        "Минимум 12 символов. Сохраните пароль в надёжном месте.";
      return;
    }
    for (const b of cloud.querySelectorAll("button")) b.disabled = true;
    try {
      report.textContent = "Подготовка профиля…";
      const r = await ctx.transfer(action, pass.value);
      report.textContent = r?.written
        ? "Файл ANIKAI.anikai записан. Дождитесь синхронизации папки."
        : r
          ? "Обновление профиля…"
          : "Отменено.";
      if (r) pass.value = "";
    } catch (e) {
      report.textContent = e.message;
    } finally {
      for (const b of cloud.querySelectorAll("button")) b.disabled = false;
    }
  }
  for (const [key, label] of [
    ["merge", "Объединить на ПК"],
    ["push", "Сохранить в папку"],
    ["pull", "Восстановить"],
  ])
    actions.append(button(label, () => transfer(key)));
  cloud.append(
    el("h3", "", "Синхронизация профиля"),
    description(
      "Выберите отдельную папку OneDrive, Dropbox или другого сервиса. Программа шифрует копию на устройстве. Пароль не сохраняется. Локальные видео остаются на ПК.",
    ),
    choose,
    chosen,
    pass,
    actions,
    description(
      "При изменениях на двух устройствах сначала объедините историю, медиатеку и избранное. После перезапуска сохраните общий результат в папку.",
    ),
    report,
  );
  content.append(room, cloud);
  async function open() {
    d.showModal();
    unread = 0;
    if (!api?.room) {
      content.replaceChildren(
        description(
          "Управление устройствами доступно в настольной версии ANIKAI.",
        ),
      );
      return;
    }
    if (!session) {
      const hosts = await api.room("addresses");
      host.replaceChildren(
        ...hosts.map(
          (h) => new Option(h === "127.0.0.1" ? "Только этот ПК" : h, h),
        ),
      );
    } else $("watchParty").textContent = "Комната открыта";
  }
  d.addEventListener("close", () => (pass.value = ""));
  for (const id of ["watchParty", "settingsConnect", "connectOpen"])
    $(id).onclick = open;
  return {
    ready() {
      if (api?.room)
        api.room("info").then((r) => {
          if (r) show(r);
        });
    },
    stop() {
      if (session?.shared) end();
    },
  };
}
