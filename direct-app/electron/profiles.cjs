const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const base = () => ({
  current: "main",
  items: [{ id: "main", name: "Основной" }],
});
function profiles(root) {
  const file = path.join(root, "profiles.json");
  let state = base();
  if (fs.existsSync(file)) {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      !Array.isArray(s.items) ||
      s.items.length > 24 ||
      !s.items.every(
        (p) =>
          p &&
          typeof p.name === "string" &&
          typeof p.id === "string" &&
          /^(main|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(p.id),
      ) ||
      !s.items.some((p) => p.id === s.current) ||
      s.items[0].id !== "main"
    )
      throw Error("Некорректный список профилей");
    state = s;
  }
  const dir =
    state.current === "main"
      ? root
      : path.join(root, "profiles", state.current);
  fs.mkdirSync(dir, { recursive: true });
  function update(action, value) {
    if (action === "list") return structuredClone(state);
    const s = structuredClone(state);
    if (action === "select") {
      if (!s.items.some((p) => p.id === value))
        throw Error("Нет такого профиля");
      s.current = value;
    } else if (action === "create" || action === "rename") {
      const name = typeof value === "string" ? value.trim() : "";
      if (
        !name ||
        name.length > 32 ||
        s.items.some((p) => p.name.toLowerCase() === name.toLowerCase())
      )
        throw Error("Нужно уникальное имя длиной до 32 символов");
      if (action === "create") {
        if (s.items.length >= 24) throw Error("Лимит профилей");
        s.items.push({ id: randomUUID(), name });
      } else s.items.find((p) => p.id === s.current).name = name;
    } else throw Error("Неизвестная команда");
    const tmp = file + "." + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(s), { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
    state = s;
    return structuredClone(s);
  }
  return { dir, update };
}
module.exports = { profiles };
