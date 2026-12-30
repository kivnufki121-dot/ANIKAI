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
  const controlLabel = "Передать гостям управление (повторное нажатие отзовёт)",
    control = checkbox(controlLabel),
    guestControl = checkbox(controlLabel),
    guestVoice = checkbox("Гости могут менять озвучку для всех"),
    voiceNote = description(""),
    permissions = description(""),
    share = checkbox("Передавать текущий локальный видеофайл");
  let remote = false,
    starting = false,
    cast = null,
    activeTurn = null,
    manual = false,
    direct = null,
    people = [],
    owner = null,
    revision = 0;
  const chooseMode = el("div", "room-modes");
  const internet = button("Через интернет", () => mode(true)),
    lan = button("По Wi-Fi", () => mode(false));
  const pairMode = button("По коду", () => mode(true, true));
  pairMode.id = "pairMode";
  chooseMode.append(internet, pairMode, lan);
  const callRoom = (cmd, data) =>
    direct ? direct.invoke(cmd, data) : api.room(cmd, data);
  const reactionBar = el("div", "room-reactions");
  for (const emoji of ["👍", "❤️", "😂", "👏", "😮"]) {
    const b = button(emoji, () => callRoom("reaction", emoji));
    b.setAttribute("aria-label", "Отправить реакцию " + emoji);
    reactionBar.append(b);
  }
  const note = description(""),
    role = el("div", "room-roster"),
    inviteText = description(""),
    err = el("p", "room-warning");
  err.setAttribute("role", "status");
  const live = checkbox("Передавать видео и звук плеера");
  live.f.checked = true;
  const microphone = button("Включить микрофон", async () => {
    if (!cast || microphone.disabled) return;
    microphone.disabled = true;
    try {
      if (cast.microphoneEnabled()) {
        cast.disableMicrophone();
        microphone.textContent = "Включить микрофон";
        ctx.notice("Микрофон отключён");
      } else {
        await cast.enableMicrophone();
        microphone.textContent = "Выключить микрофон";
        ctx.notice("Микрофон включён для гостей");
      }
    } catch (e) {
      err.textContent = e.message;
    } finally {
      microphone.disabled = false;
    }
  });
  microphone.id = "roomMicrophone";
  microphone.hidden = true;
  const remoteOptions = el("div"),
    advanced = el("details"),
    turn = input("turns:turn.example.org:5349"),
    user = input("Имя пользователя TURN"),
    secret = input("Пароль TURN", "password");
  secret.autocomplete = "off";
  user.autocomplete = "off";
  advanced.append(
    el("summary", "", "Сложные сети · настройки TURN"),
    description(
      "Необязательно. Если мобильная сеть блокирует прямое соединение, укажите свой TURN-сервер. Данные используются только на этом ПК до закрытия комнаты.",
    ),
    turn,
    user,
    secret,
  );
  const help = description("");
  live.f.onchange = () => {
    help.textContent = live.f.checked
      ? "Зрители получат изображение и звук через WebRTC. Камера не используется; микрофон включается отдельной кнопкой после создания комнаты."
      : "Каждый зритель открывает свой видеофайл. Паузы и перемотка будут общими.";
    advanced.hidden = !live.f.checked;
  };
  live.f.onchange();
  remoteOptions.append(live.label, help, advanced);
  function mode(isRemote, byCode = false) {
    if (starting || session) return;
    remote = isRemote;
    manual = byCode;
    lan.setAttribute("aria-pressed", String(!remote));
    internet.setAttribute("aria-pressed", String(remote && !manual));
    pairMode.setAttribute("aria-pressed", String(manual));
    live.label.hidden = help.hidden = badge.hidden = manual;
    advanced.hidden = !manual && !live.f.checked;
    start.textContent = manual ? "Создать код" : "Создать комнату";
    note.textContent = manual
      ? "Для двоих без публичной ссылки. Передаются видео и звук плеера. Обменяйтесь кодами лично. В них есть сетевые адреса. Для их определения используются STUN-серверы Google и Cloudflare. Передавайте только то, чем вправе делиться."
      : remote
        ? "Откройте серию и отправьте ссылку друзьям. Им понадобится только браузер. Вы решаете, кого пустить в комнату."
        : "Подключите устройства к одной доверенной сети Wi-Fi. HTTP не шифруется. Гости выбирают свою копию серии или получают разрешённый локальный файл.";
    remoteOptions.hidden = !remote;
    share.label.hidden = remote;
    host.hidden = remote;
    err.textContent = "";
  }
  const badge = el(
    "p",
    "sub",
    "До 4 зрителей · 4 часа · Cloudflare Quick Tunnel",
  );
  remoteOptions.prepend(badge);
  function configure() {
    if (!turn.value.trim()) return null;
    const urls = turn.value.trim();
    if (
      !/^turns?:[a-z0-9.-]+(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/i.test(
        urls,
      ) ||
      !user.value.trim() ||
      !secret.value
    )
      throw Error("Проверьте адрес TURN, имя и пароль.");
    const settings = {
      urls,
      username: user.value.trim(),
      credential: secret.value,
    };
    try {
      const probe = new RTCPeerConnection({ iceServers: [settings] });
      probe.close();
    } catch {
      throw Error("Проверьте адрес и порт TURN-сервера.");
    }
    return settings;
  }
  const labels = new Map();
  function feedback(id, text) {
    if (!id) err.textContent = text;
    else {
      labels.set(id, text);
      roster();
    }
  }
  const toast = button(
    "",
    async () => {
      if (document.fullscreenElement)
        await document.exitFullscreen().catch(() => {});
      if (!d.open) await open();
      role.scrollIntoView({ block: "nearest" });
    },
    "room-toast",
  );
  toast.hidden = true;
  function placeToast() {
    const stage = $("playerStage");
    (stage && document.fullscreenElement === stage
      ? stage
      : document.body
    ).append(toast);
  }
  document.addEventListener("fullscreenchange", placeToast);
  placeToast();
  function roster() {
    role.replaceChildren();
    const waiting = people.filter((p) => !p.approved);
    toast.hidden = !waiting.length || d.open || !session?.internet;
    toast.textContent =
      "Заявка на вход · " + (waiting[0]?.name || "") + "  ·  Открыть";
    if (!session?.internet || session.direct) return;
    $("watchParty").textContent = waiting.length
      ? "Заявки · " + waiting.length
      : "Комната · " + people.filter((p) => p.approved).length;
    role.append(
      el(
        "h4",
        "",
        "Зрители · " + people.filter((p) => p.approved).length + " из 4",
      ),
    );
    if (!people.length)
      role.append(
        description(
          "Пока никто не подключился. Здесь появятся заявки на вход.",
        ),
      );
    for (const p of [...waiting, ...people.filter((p) => p.approved)]) {
      const who = el("div", "room-name", p.name);
      who.append(
        el(
          "small",
          "sub",
          p.approved
            ? session.live
              ? labels.get(p.id) || "Подключение…"
              : "Синхронизация"
            : "Запрашивает доступ",
        ),
      );
      const action = async (cmd) => {
        try {
          await api.room(cmd, { id: p.id });
        } catch (e) {
          err.textContent = e.message;
        }
      };
      const row = line(who);
      if (!p.approved)
        row.append(button("Впустить", () => action("admit"), "primary"));
      row.append(
        button(p.approved ? "Отключить" : "Отклонить", () => action("remove")),
      );
      role.append(row);
    }
  }
  function rosterUpdate(list) {
    const newRequest = list.some(
      (p) => !p.approved && !people.some((x) => x.id === p.id),
    );
    people = list;
    backup.hidden = !!people.length;
    for (const id of labels.keys())
      if (!people.some((p) => p.id === id)) labels.delete(id);
    roster();
    if (newRequest && d.open) {
      role.scrollTop = 0;
      role.scrollIntoView({ block: "nearest" });
    }
    cast?.update(people);
  }
  function initCast(settings) {
    if (!window.RTCPeerConnection || !video.captureStream)
      throw Error("В этой версии плеера трансляция недоступна.");
    cast = ctx.liveHost(
      video,
      (cmd, m) => api.room(cmd, m),
      feedback,
      settings,
    );
    cast.prepare();
    activeTurn = settings;
    owner = state().current?.id;
  }
  function lock(on) {
    starting = on;
    for (const f of setup.querySelectorAll("input,button,select"))
      f.disabled = on;
    cancel.disabled = false;
    cancel.hidden = !on;
    start.textContent = on
      ? "Подключение…"
      : manual
        ? "Создать код"
        : "Создать комнату";
  }
  const cancel = button("Отмена", async () => {
    revision++;
    direct?.close();
    direct = null;
    cast?.close();
    cast = null;
    activeTurn = null;
    await api.room("end");
    lock(false);
    status.textContent = "";
  });
  cancel.hidden = true;
  const start = button(
    "Создать комнату",
    async () => {
      if (starting || session) return;
      const version = ++revision;
      lock(true);
      err.textContent = "";
      try {
        const s = state(),
          source = s.current?.demo
            ? s.selectedSource?.id === "demo-audio"
              ? "demo-audio"
              : "demo"
            : s.selectedSource?.url?.match(
                /^anikai-media:\/\/([a-f0-9-]+)\/video$/i,
              )?.[1];
        if (!remote && share.f.checked && !source)
          throw Error("Сначала откройте свой локальный файл в плеере.");
        if (remote && (manual || live.f.checked)) {
          if (!s.current || !s.selectedSource)
            throw Error(
              "Откройте нужную серию и запустите видео перед созданием комнаты.",
            );
          initCast(configure());
        }
        if (manual) {
          status.textContent = "Готовим приглашение для одного зрителя…";
          const link = (direct = ctx.directHost(
            cast.direct(),
            (m) => {
              if (link === direct) receive(m);
            },
            (stage) => {
              if (link === direct) directStatus(stage);
            },
          ));
          const r = await link.offer(control.f.checked);
          if (version === revision && direct === link) show(r);
          return;
        }
        status.textContent = remote
          ? "Создаём ссылку и проверяем доступность. Это может занять до минуты…"
          : "";
        const r = await api.room(
          "start",
          remote
            ? {
                internet: true,
                live: live.f.checked,
                control: control.f.checked,
              }
            : {
                host: host.value,
                control: control.f.checked,
                share: share.f.checked ? source : false,
              },
        );
        if (version !== revision) return;
        if (r) show(r);
        else show(null);
      } catch (e) {
        if (version === revision) {
          const enabled = control.f.checked;
          show(null);
          control.f.checked = enabled;
          err.textContent =
            e.message +
            (remote && !manual ? " Для двоих попробуйте «По коду»." : "");
        }
      } finally {
        if (version === revision) lock(false);
      }
    },
    "primary",
  );
  setup.append(
    chooseMode,
    note,
    remoteOptions,
    share.label,
    control.label,
    line(host, start, cancel),
    reactionBar,
  );
  mode(false);
  const url = input("Ссылка для подключения"),
    qr = el("img");
  url.readOnly = true;
  url.onclick = () => url.select();
  qr.id = "roomQR";
  qr.alt = "Код подключения к комнате";
  const end = async () => {
    if (session) {
      const wasDirect = session.direct;
      show(null);
      if (!wasDirect) await api.room("end");
    }
  };
  const send = () => {
    if (msg.value.trim()) {
      callRoom("say", msg.value);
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
  guestVoice.f.id = "guestVoice";
  guestVoice.f.onchange = async () => {
    const run = session,
      enabled = guestVoice.f.checked;
    if (!run?.internet || !run.live) return;
    guestVoice.f.disabled = true;
    const ok = await callRoom("voiceControl", enabled).catch(() => false);
    if (run !== session) return;
    if (ok) run.voiceControl = enabled;
    guestVoice.f.checked = !!run.voiceControl;
    guestVoice.f.disabled = false;
    if (!ok) err.textContent = "Не удалось изменить доступ к озвучке.";
    broadcast();
  };
  guestControl.f.id = "guestControl";
  permissions.setAttribute("role", "status");
  function showPermissions() {
    guestControl.f.disabled = false;
    guestControl.f.checked = !!session?.control;
    guestVoice.label.hidden = voiceNote.hidden = !session?.live;
    guestVoice.f.checked = !!session?.voiceControl;
    guestVoice.f.disabled = false;
    permissions.textContent = session?.control
      ? "Управление передано гостям: пауза, продолжение и перемотка действуют для всей комнаты. Нажмите флажок ещё раз, чтобы отозвать доступ."
      : "Управление у ведущего. Гости могут поставить видео на паузу только у себя.";
  }
  guestControl.f.onchange = async () => {
    const run = session,
      enabled = guestControl.f.checked;
    if (!run) return;
    guestControl.f.disabled = true;
    const ok = await callRoom("control", enabled).catch(() => false);
    if (run !== session) return;
    if (ok) run.control = enabled;
    showPermissions();
    if (!ok)
      permissions.textContent =
        "Не удалось изменить права гостей. Повторите попытку.";
  };
  const copyInvite = button("Копировать", async () => {
    if (!url.value) return;
    const ok = await ctx.pairTools().copy(url);
    copyInvite.textContent = ok ? "Скопировано" : "Выделено · Ctrl+C";
  });
  const saveGuest = button("Сохранить плеер для гостя", async () => {
    saveGuest.disabled = true;
    try {
      if (await api.room("saveGuest"))
        ctx.notice("Отправьте другу HTML-файл и код отдельными сообщениями.");
    } catch {
      err.textContent =
        "Не удалось сохранить гостевой плеер. Выберите другую папку и расширение .html.";
    } finally {
      saveGuest.disabled = false;
    }
  });
  saveGuest.id = "saveGuest";
  const reply = input("Вставьте ответ гостя ANS1…");
  reply.id = "pairAnswer";
  reply.maxLength = 65536;
  reply.spellcheck = false;
  reply.autocomplete = "off";
  const accept = button(
    "Подключить гостя",
    async () => {
      const link = direct;
      if (!link || accept.disabled) return;
      accept.disabled = true;
      err.textContent = "";
      try {
        await link.accept(reply.value);
      } catch (e) {
        if (direct === link) {
          err.textContent = e.message;
          accept.disabled = false;
        }
      }
    },
    "primary",
  );
  accept.id = "pairAccept";
  const response = el("div", "room-code");
  response.append(
    description(
      "2. Получите ответ от друга. Вставляйте код только от того, кому доверяете.",
    ),
    reply,
    line(accept),
  );
  const check = button("Проверить ещё раз", async () => {
    const r = session;
    if (!r || check.disabled) return;
    check.disabled = true;
    linkNote.textContent = "Проверяем страницу комнаты…";
    const result = await api.room("checkLink").catch(() => false);
    if (r !== session) return;
    r.linkStatus = result || "network";
    linkState(r);
  });
  check.id = "roomRecheck";
  const override = button("Показать ссылку без проверки", () => {
    if (session) reveal(session);
  });
  const backup = button("Перейти на код", async () => {
    if (!session || session.direct || people.length || backup.disabled) return;
    const enabled = session.control,
      voice = session.voiceControl,
      config = activeTurn;
    backup.disabled = true;
    await end();
    backup.disabled = false;
    if (session || starting || !d.open) return;
    mode(true, true);
    control.f.checked = enabled;
    if (config) secret.value = config.credential;
    restoreVoice = !!voice;
    start.click();
  });
  backup.id = "roomBackup";
  let restoreVoice = false;
  const linkNote = description("");
  linkNote.setAttribute("role", "status");
  const linkActions = line(check, override, backup);
  function reveal(r) {
    url.hidden = copyInvite.hidden = false;
    url.value = r.url;
    url.setAttribute(
      "aria-label",
      r.direct ? "Код приглашения" : "Ссылка для подключения",
    );
    qr.hidden = !!r.direct;
    if (!r.direct) qr.src = r.qr;
    copyInvite.textContent = r.direct ? "Копировать код" : "Копировать";
    override.hidden = true;
  }
  function linkState(r) {
    const unverified = !!(
      r.internet &&
      !r.direct &&
      r.linkStatus &&
      r.linkStatus !== "ok"
    );
    linkActions.hidden = linkNote.hidden = !unverified;
    backup.hidden = !!people.length;
    check.disabled = false;
    if (!unverified) {
      if (r.linkStatus === "ok")
        inviteText.textContent =
          "Страница открывается с этого ПК. Поделитесь ссылкой или QR-кодом. Подтвердите каждую заявку. Комната закроется в " +
          new Date(r.until).toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit",
          }) +
          ".";
      reveal(r);
      return;
    }
    qr.removeAttribute("src");
    url.value = "";
    qr.hidden = url.hidden = copyInvite.hidden = true;
    override.hidden = false;
    inviteText.textContent =
      "Если адрес недоступен только у вас, гость может попробовать открыть его со своей стороны.";
    linkNote.textContent =
      {
        dns: "Компьютер пока не находит адрес комнаты.",
        limited: "Cloudflare временно ограничил запросы.",
        page: "По ссылке пока не открывается эта комната.",
      }[r.linkStatus] || "Страница комнаты пока не отвечает.";
  }
  function directStatus(stage) {
    response.hidden =
      inviteText.hidden =
      url.hidden =
      copyInvite.hidden =
      saveGuest.hidden =
        true;
    qr.hidden = true;
    reply.value = "";
    url.value = "";
    err.textContent = "";
    status.textContent = {
      connecting: "Ответ принят · соединяем плееры…",
      connected: "В эфире · один зритель",
      disconnected: "Связь с гостем прервалась. Ждём восстановления…",
    }[stage];
    $("watchParty").textContent =
      stage === "connected" ? "Комната · 1" : "Комната открыта";
  }
  active.append(
    guestControl.label,
    permissions,
    guestVoice.label,
    voiceNote,
    microphone,
    linkNote,
    linkActions,
    inviteText,
    qr,
    url,
    line(copyInvite, saveGuest, button("Закрыть комнату", end)),
    response,
    role,
    chat,
    msg,
    button("Отправить", send),
  );
  room.append(el("h3", "", "Смотреть вместе"), status, err, setup, active);
  active.hidden = true;
  let media = Date.now(),
    lastSource,
    signature = "";
  // Reject a queued seek or track switch after the source/episode changes.
  function snapshot(s) {
    const audio = $("audio");
    const options =
      session?.live &&
      !audio.disabled &&
      audio.options.length >= 2 &&
      audio.options.length <= 32
        ? [...audio.options]
        : [];
    const key = JSON.stringify([
      s.current?.id,
      s.episode,
      options.map((o) => o.textContent),
    ]);
    if (lastSource !== s.selectedSource || signature !== key) {
      lastSource = s.selectedSource;
      signature = key;
      media++;
    }
    const duration =
      Number.isFinite(video.duration) && video.readyState >= 1
        ? video.duration
        : 0;
    const tracks = options.map((o) => ctx.voiceStudio(o.textContent));
    return { media, duration, tracks, track: audio.selectedIndex };
  }
  video.addEventListener("emptied", () => {
    media++;
  });
  async function broadcast() {
    if (!session) return;
    const run = session;
    const s = state();
    if (session.internet && session.live && owner !== s.current?.id) {
      await end();
      return;
    }
    const now = snapshot(s);
    if (session.live) {
      const note =
        now.tracks.length > 1
          ? "Дорожек в плеере — " +
            now.tracks.length +
            ". Выбор гостя не меняет ваши предпочтения."
          : "Переключение доступно, когда в самом видео несколько аудиодорожек.";
      if (voiceNote.textContent !== note) voiceNote.textContent = note;
    }
    const alive = await callRoom("state", {
      ...now,
      title: s.current ? ctx.title(s.current) : "ANIKAI",
      episode: s.episode,
      time: video.currentTime,
      paused: video.paused || video.ended || video.readyState < 3,
      speed: video.playbackRate,
    }).catch(() => false);
    if (!alive && run === session) show(null);
  }
  for (const event of [
    "pause",
    "playing",
    "seeked",
    "ratechange",
    "durationchange",
    "waiting",
  ])
    video.addEventListener(event, broadcast);
  function show(r) {
    session = r;
    microphone.hidden = !r?.live;
    if (!r) microphone.textContent = "Включить микрофон";
    showPermissions();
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
      inviteText.hidden = false;
      response.hidden = saveGuest.hidden = !r.direct;
      accept.disabled = false;
      if (r.direct) {
        status.textContent = "По коду · для двоих";
        inviteText.textContent =
          "1. Отправьте код другу в личном сообщении. У него есть 10 минут. На Android он открывает «Вместе → Войти по коду», на компьютере — файл ANIKAI-Guest.html. Нажмите «Сохранить плеер для гостя», чтобы отправить ему файл без кода и личных данных.";
        if (restoreVoice) {
          restoreVoice = false;
          guestVoice.f.click();
        }
      } else if (r.internet) {
        status.textContent = r.live
          ? "Трансляция · через интернет"
          : "Свои копии · через интернет";
        inviteText.textContent =
          "Поделитесь ссылкой или QR-кодом. Подтвердите каждую заявку. Комната закроется в " +
          new Date(r.until).toLocaleTimeString("ru-RU", {
            hour: "2-digit",
            minute: "2-digit",
          }) +
          ".";
        if (r.live && !cast)
          try {
            initCast(null);
          } catch (e) {
            err.textContent = e.message;
            end();
            return;
          }
        rosterUpdate(r.list || []);
      } else
        inviteText.textContent =
          "Ссылка и QR-код работают в одной локальной сети.";
      linkState(r);
      broadcast();
      timer = setInterval(broadcast, 600);
    } else {
      restoreVoice = false;
      direct?.close();
      direct = null;
      reply.value = "";
      cast?.close();
      cast = null;
      activeTurn = null;
      owner = null;
      secret.value = "";
      people = [];
      labels.clear();
      roster();
      qr.removeAttribute("src");
      chat.replaceChildren();
      url.value = "";
      share.f.checked = false;
      control.f.checked = false;
    }
  }
  function receive(m) {
    if (m.cmd === "ended") {
      show(null);
      if (m.reason) {
        err.textContent = m.reason;
        ctx.notice(m.reason);
      }
      return;
    }
    if (session?.internet) {
      if (m.cmd === "members") {
        rosterUpdate(m.list);
        return;
      }
      if (["answer", "ice", "reconnect"].includes(m.cmd)) {
        cast?.signal(m);
        return;
      }
    }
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
    if (m.cmd === "reaction" && m.reaction?.emoji) {
      const r = m.reaction;
      ctx.notice((r.name || "Гость") + " " + r.emoji);
      return;
    }
    if (m.cmd === "voice" || m.cmd === "seek") {
      const now = snapshot(state());
      if (m.media !== now.media) return;
      if (
        m.cmd === "voice" &&
        session.live &&
        session.voiceControl &&
        Number.isInteger(m.track) &&
        m.track >= 0 &&
        m.track < now.tracks.length
      ) {
        ctx.roomTrack(m.track);
        ctx.notice(
          "Гость выбрал озвучку · " +
            (now.tracks[m.track] || "Дорожка " + (m.track + 1)),
        );
        broadcast();
      }
      if (
        m.cmd === "seek" &&
        session.control &&
        now.duration > 0 &&
        Number.isFinite(m.time) &&
        m.time >= 0 &&
        m.time <= now.duration
      )
        video.currentTime = m.time;
      return;
    }
    if (!session.control) return;
    if (m.cmd === "pause") video.pause();
    if (m.cmd === "play") video.play().catch(() => {});
    if (m.cmd === "forward" || m.cmd === "back")
      video.currentTime = Math.max(
        0,
        video.currentTime + (m.cmd === "forward" ? 10 : -10),
      );
  }
  api?.onRoom?.((m) => {
    if (!direct) receive(m);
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
    toast.hidden = true;
    unread = 0;
    if (!api?.room) {
      content.replaceChildren(
        description(
          "Управление устройствами доступно в настольной версии ANIKAI.",
        ),
      );
      return;
    }
    if (!session && !starting) {
      mode(!!state().selectedSource);
      const hosts = await api.room("addresses");
      host.replaceChildren(
        ...hosts.map(
          (h) => new Option(h === "127.0.0.1" ? "Только этот ПК" : h, h),
        ),
      );
    } else if (session?.internet) roster();
    else if (session) $("watchParty").textContent = "Комната открыта";
  }
  d.addEventListener("close", () => {
    pass.value = "";
    secret.value = "";
    roster();
    if (starting) cancel.click();
  });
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
      cast?.detach();
      if (session?.shared) end();
    },
    detail(a) {
      if (session?.internet && session.live && owner !== a.id) end();
    },
    view(v) {
      if (
        session?.internet &&
        session.live &&
        v !== "detail" &&
        !document.body.classList.contains("mini")
      )
        end();
    },
  };
}
