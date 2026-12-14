export function episodeChanges(previous, episodes) {
  const current = {};
  const messages = [];
  for (const e of episodes || []) {
    if (!(e?.ordinal > 0)) continue;
    const quality = Math.max(
      0,
      ...(e.sources || [])
        .flatMap((s) => s.variants || [])
        .map((v) => Number(v.height) || 0),
    );
    if (!quality) continue;
    current[e.ordinal] = quality;
    if (previous && (!previous[e.ordinal] || previous[e.ordinal] < quality))
      messages.push(
        (previous[e.ordinal] ? "Качество" : "Озвучка") +
          " · серия " +
          e.ordinal +
          " · " +
          quality +
          "p",
      );
  }
  return { current: { ...previous, ...current }, messages };
}
export function setupAlerts(ctx) {
  const { $, api, state, el, button, title } = ctx,
    p = state().settings;
  if (!p.alerts || typeof p.alerts !== "object" || Array.isArray(p.alerts))
    p.alerts = {};
  if (!Array.isArray(p.inbox)) p.inbox = [];
  const { content, d } = ctx.dialog("inbox", "Уведомления");
  const opt = $("trackDubs"),
    result = $("dubState");
  opt.checked = p.trackDubs === true;
  let pending = false;
  function badge() {
    $("inboxOpen").textContent =
      "Уведомления" + (p.unread ? " · " + p.unread : "");
  }
  function open() {
    content.replaceChildren();
    p.unread = 0;
    ctx.save();
    badge();
    if (!p.inbox.length)
      content.append(
        el(
          "p",
          "sub",
          "Пока нет уведомлений. В настройках можно включить отслеживание озвучек.",
        ),
      );
    for (const item of p.inbox.slice(0, 60)) {
      if (!item?.anime?.id) continue;
      const b = button(
        "",
        () => {
          d.close();
          ctx.openAnime(item.anime);
        },
        "pick-title",
      );
      const a = el("span", "", title(item.anime));
      a.append(
        el(
          "small",
          "sub",
          item.text + " · " + new Date(item.date).toLocaleDateString("ru"),
        ),
      );
      b.append(a);
      content.append(b);
    }
    if (p.inbox.length)
      content.append(
        button("Очистить", () => {
          p.inbox = [];
          open();
        }),
      );
    if (!d.open) d.showModal();
  }
  $("inboxOpen").onclick = open;
  badge();
  async function run() {
    if (pending || !p.trackDubs || !api?.libriaDetails) return;
    const { library, favorites } = state();
    const getId = (a) =>
      a?.provider === "libria" ? a.providerId : a?.linkedLibria;
    const pairs = [
      ...new Map(
        [
          ...Object.values(favorites),
          ...Object.values(library)
            .filter((x) => x?.status !== "Брошено")
            .map((x) => x?.anime),
        ]
          .map((a) => [getId(a), a])
          .filter(([id]) => Number.isSafeInteger(id) && id > 0),
      ),
    ];
    const keys = new Set(pairs.map(([id]) => String(id)));
    for (const k of Object.keys(p.alerts)) if (!keys.has(k)) delete p.alerts[k];
    const batch = pairs
      .sort(
        ([a], [b]) => (p.alerts[a]?.checked || 0) - (p.alerts[b]?.checked || 0),
      )
      .slice(0, 10);
    result.textContent = "Проверяем AniLiberty…";
    pending = true;
    let ok = 0,
      added = 0;
    try {
      for (const [id, anime] of batch) {
        if (!p.trackDubs) break;
        try {
          const r = await api.libriaDetails(id);
          if (!p.trackDubs) break;
          const row = episodeChanges(p.alerts[id]?.current, r.episodes);
          ok++;
          p.alerts[id] = { current: row.current, checked: Date.now() };
          for (const text of row.messages.slice(-12)) {
            p.inbox.unshift({ text, anime, date: Date.now() });
            added++;
          }
        } catch {
          p.alerts[id] = { ...p.alerts[id], checked: Date.now() };
        }
      }
      if (!p.trackDubs) return;
      p.inbox = p.inbox.slice(0, 60);
      p.unread = Math.min(60, (Number(p.unread) || 0) + added);
      if (added) {
        const first = p.inbox[0],
          msg = title(first.anime) + " · " + first.text;
        ctx.notice(msg);
        badge();
        if (p.nativeReminder) api.notifyDub?.(msg).catch(() => {});
      }
      result.textContent = batch.length
        ? "Проверено " +
          ok +
          " из " +
          batch.length +
          " · Новых событий " +
          added
        : "Добавьте в избранное тайтл AniLiberty или связанный с ним тайтл.";
      await ctx.save();
    } finally {
      pending = false;
    }
  }
  opt.onchange = () => {
    p.trackDubs = opt.checked;
    ctx.save();
    if (opt.checked) run();
    else result.textContent = "Проверка отключена.";
  };
  $("dubCheck").onclick = () =>
    opt.checked
      ? run()
      : (result.textContent = "Сначала включите отслеживание озвучек.");
  return {
    ready() {
      if (p.trackDubs) setTimeout(run, 12000);
      setInterval(run, 30 * 60 * 1000);
    },
  };
}
