import { matchVoiceFiles } from "./voice-match.mjs";
import { voiceStudio } from "./voices.mjs";

function fileSelection(files, options) {
  if (!files?.length) return null;
  const { matched, skipped } = matchVoiceFiles(files, options);
  return {
    skipped,
    files: matched.map(({ index, number, studio }) => ({
      ...files[index],
      number,
      studio,
    })),
  };
}

function report(added, episodes, studios, skipped) {
  const parts = added
    ? [
        "Добавлено файлов — " + added,
        "серий — " + episodes.size,
        [...studios].join(", "),
      ]
    : ["Новых озвучек нет"];
  for (const [k, label] of [
    ["duplicate", "уже в медиатеке"],
    ["unknown", "студия не определена"],
    ["number", "номер серии неясен"],
    ["range", "вне сезона"],
    ["unsupported", "формат не поддерживается"],
    ["unreadable", "не удалось прочитать"],
  ])
    if (skipped[k]) parts.push(label + " — " + skipped[k]);
  return parts.join(" · ");
}

export function setupVoiceLibrary({ $, api, state, refresh }) {
  const panel = $("voiceLibrary"),
    status = $("voiceReport"),
    undo = $("undoVoices"),
    files = $("voiceFiles"),
    folder = $("voiceFolder"),
    choices = $("sourceShortcuts");
  let last = null,
    busy = false;
  function reset() {
    last = null;
    status.textContent = "";
    undo.hidden = true;
    folder.hidden = !api?.pickVoiceFolder;
    files.hidden = !api?.pickVideos;
    panel.hidden = !!state().current?.demo || (folder.hidden && files.hidden);
  }
  function lock(value) {
    busy = value;
    folder.disabled = files.disabled = undo.disabled = busy;
    panel.setAttribute("aria-busy", String(busy));
  }
  function render(list, selected) {
    choices.replaceChildren();
    choices.hidden = true;
    const groups = new Map();
    for (const source of list) {
      if (source.type !== "file" || !source.studio) continue;
      const label = voiceStudio(source.studio);
      if (!label) continue;
      const g = groups.get(label) || [];
      g.push(source);
      groups.set(label, g);
    }
    if (!groups.size || list.length < 2) return;
    const title = document.createElement("strong");
    title.textContent = "С компьютера";
    choices.append(title);
    for (const [name, items] of groups) {
      const match = items.find((x) => x.id === selected?.id);
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name + (items.length > 1 ? " · " + items.length : "");
      b.title =
        items.length > 1
          ? "Откройте список источников для выбора файла"
          : items[0].name;
      b.setAttribute("aria-pressed", String(!!match));
      b.onclick = () => {
        if (items.length > 1) {
          const menu = $("dub");
          menu.focus();
          try {
            menu.showPicker?.();
          } catch {}
          return;
        }
        if (match) return;
        $("dub").value = items[0].id;
        $("dub").dispatchEvent(new Event("change"));
      };
      choices.append(b);
    }
    choices.hidden = false;
  }
  async function add(byFolder) {
    const { current, episode, movie, revision, blocked } = state();
    if (busy || !current || current.demo) return;
    if (blocked) {
      status.textContent = "Медиатека пока недоступна для сохранения.";
      return;
    }
    const before = status.textContent;
    const options = { total: current.episodes, episode, movie };
    const stillOpen = () =>
      state().revision === revision && state().current?.id === current.id;
    lock(true);
    status.textContent = byFolder
      ? "Ищем серии в выбранной папке…"
      : "Выберите видео одного сезона…";
    try {
      const picked = byFolder
        ? await api.pickVoiceFolder(options)
        : fileSelection(await api.pickVideos(), options);
      if (!stillOpen()) return;
      if (!picked) {
        status.textContent = before;
        return;
      }
      const s = state();
      if (s.blocked || s.episode !== episode) {
        status.textContent =
          "Серия или медиатека изменилась. Выберите файлы ещё раз.";
        return;
      }
      const skipped = { ...picked.skipped, duplicate: 0 };
      const keys = new Set(),
        ids = new Set(),
        episodes = new Set(),
        studios = new Set();
      for (const file of picked.files) {
        const { studio, number, url, name } = file;
        if (!studio || !url || !Number.isSafeInteger(number) || number < 1)
          continue;
        const key = current.id + ":" + number;
        const old = s.sources[key] || [];
        if (old.some((x) => x.url === url)) {
          skipped.duplicate++;
          continue;
        }
        const id = crypto.randomUUID();
        s.sources[key] = [
          ...old,
          {
            id,
            studio,
            provider: "Локальные файлы",
            name: studio + " · " + name,
            url,
            type: "file",
          },
        ];
        ids.add(id);
        keys.add(key);
        studios.add(studio);
        episodes.add(number);
      }
      if (ids.size) {
        last = { keys, ids, revision };
        undo.hidden = false;
        refresh(Math.min(...episodes));
      }
      status.textContent = report(ids.size, episodes, studios, skipped);
    } catch (e) {
      if (stillOpen())
        status.textContent = String(e.message).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        );
    } finally {
      lock(false);
    }
  }
  files.onclick = () => add(false);
  folder.onclick = () => add(true);
  undo.onclick = () => {
    const s = state();
    if (!last || busy || last.revision !== s.revision) return;
    if (s.blocked) {
      status.textContent = "Дождитесь сохранения медиатеки.";
      return;
    }
    for (const key of last.keys) {
      const previous = s.sources[key];
      if (!previous) continue;
      const remain = previous.filter((x) => !last.ids.has(x.id));
      if (remain.length) s.sources[key] = remain;
      else delete s.sources[key];
    }
    last = null;
    undo.hidden = true;
    refresh();
    status.textContent =
      "Последнее добавление отменено. Видеофайлы остались на диске.";
  };
  return { reset, render };
}
