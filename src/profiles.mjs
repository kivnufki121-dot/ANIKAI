export function calendarSummary(stat, now = new Date()) {
  const days = stat?.days || {},
    key = (d) =>
      [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
  let streak = 0;
  const day = new Date(now);
  if (!(days[key(day)] > 0)) day.setDate(day.getDate() - 1);
  while (days[key(day)] > 0 && streak < 366) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  const xp = Math.max(0, Math.floor((Number(stat?.total) || 0) / 60));
  return { xp, streak, level: Math.floor(Math.sqrt(xp / 60)) + 1 };
}
export function setupProfiles(ctx) {
  const { $, el, state, button, api } = ctx;
  const date = new Date();
  date.setDate(1);
  const stat = () => state().settings.watchStats || {};
  const duration = (s) =>
    s > 0
      ? Math.floor(s / 3600) +
        " ч " +
        Math.floor((s % 3600) / 60) +
        " мин " +
        Math.floor(s % 60) +
        " с"
      : "Нет просмотров";
  function calendar() {
    const d = new Date(date);
    let y = d.getFullYear(),
      m = d.getMonth();
    const g = $("profileMonth"),
      box = $("profileCalendar"),
      out = $("dayResult");
    g.textContent = d.toLocaleDateString("ru", {
      month: "long",
      year: "numeric",
    });
    box.replaceChildren();
    out.textContent = "";
    for (const txt of ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"])
      box.append(el("small", "sub", txt));
    for (let k = 0; k < (d.getDay() + 6) % 7; k++) box.append(el("span"));
    const s = stat(),
      summary = calendarSummary(s),
      year = s.years?.[y] || {};
    const top = (field) =>
      Object.entries(year[field] || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k]) => k)
        .join(", ");
    const total = Object.entries(s.days || {})
      .filter(([k]) => k.startsWith(y + "-"))
      .reduce((r, [, v]) => r + (Number(v) || 0), 0);
    $("profileLevel").textContent =
      "Уровень " +
      summary.level +
      " · " +
      summary.xp +
      " XP · Дней подряд " +
      summary.streak;
    $("yearResult").textContent =
      y +
      " · " +
      duration(Math.max(total, year.total || 0)) +
      (top("genres") ? " · " + top("genres") : "") +
      (top("studios") ? " · Озвучки — " + top("studios") : "");
    for (; d.getMonth() === m; d.setDate(d.getDate() + 1)) {
      const key = [
          y,
          String(m + 1).padStart(2, "0"),
          String(d.getDate()).padStart(2, "0"),
        ].join("-"),
        seconds = s.days?.[key] || 0;
      const b = button(
        String(d.getDate()),
        () => (out.textContent = b.title),
        "activity-day",
      );
      b.title = key + " · " + duration(seconds);
      b.setAttribute("aria-label", b.title);
      b.dataset.level =
        seconds >= 3600 ? "3" : seconds >= 600 ? "2" : seconds > 0 ? "1" : "0";
      box.append(b);
    }
  }
  $("calendarPrev").onclick = () => {
    date.setMonth(date.getMonth() - 1);
    calendar();
  };
  $("calendarNext").onclick = () => {
    date.setMonth(date.getMonth() + 1);
    calendar();
  };
  async function execute(action = "list", value) {
    const label = $("profileInfo");
    try {
      if (action === "select") {
        ctx.video.pause();
        ctx.saveProgress(true);
        await ctx.save();
      }
      const result = await api.profiles(action, value);
      const { items, current } = result,
        selected = items.find((p) => p.id === current);
      $("chooseProfile").replaceChildren(
        ...items.map((p) => new Option(p.name, p.id, false, p.id === current)),
      );
      if (!state().settings.profileNickname)
        $("navNickname").textContent = selected.name;
      label.textContent =
        action === "create"
          ? "Профиль создан. Выберите его и нажмите «Перейти»."
          : action === "select"
            ? "Перезапуск…"
            : "Сейчас активен профиль «" + selected.name + "».";
      $("profileNewName").value = "";
    } catch (e) {
      label.textContent = e.message;
    }
  }
  $("profileNewName").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("createProfile").click();
    }
  };
  $("createProfile").onclick = () =>
    execute("create", $("profileNewName").value);
  $("renameProfile").onclick = () =>
    execute("rename", $("profileNewName").value);
  $("switchProfile").onclick = () =>
    execute("select", $("chooseProfile").value);
  $("profilesBox").hidden = !api?.profiles;
  return {
    ready() {
      if (api?.profiles) execute();
    },
    profile() {
      calendar();
      if (api?.profiles) execute();
    },
  };
}
