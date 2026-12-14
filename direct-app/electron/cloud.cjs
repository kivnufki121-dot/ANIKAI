const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { promisify } = require("node:util");
const { validateBackup, portableBackup } = require("./store.cjs");
const derive = promisify(crypto.pbkdf2);
async function keyFor(pass, salt) {
  if (typeof pass !== "string" || pass.length < 12 || pass.length > 256)
    throw Error("Нужен пароль от 12 до 256 символов");
  return derive(pass, salt, 600000, 32, "sha256");
}
async function seal(data, pass) {
  validateBackup(data);
  const salt = crypto.randomBytes(16),
    iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    await keyFor(pass, salt),
    iv,
  );
  cipher.setAAD(Buffer.from("ANIKAI8"));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify({ data, time: Date.now() })),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return Buffer.concat([Buffer.from("ANIKAI8"), salt, iv, encrypted]);
}
async function unseal(bytes, pass) {
  if (
    bytes.length > 53000000 ||
    bytes.length < 52 ||
    bytes.subarray(0, 7).toString() !== "ANIKAI8"
  )
    throw Error("Неверный формат ANIKAI");
  const k = await keyFor(pass, bytes.subarray(7, 23));
  const cipher = crypto.createDecipheriv(
    "aes-256-gcm",
    k,
    bytes.subarray(23, 35),
  );
  cipher.setAAD(Buffer.from("ANIKAI8"));
  cipher.setAuthTag(bytes.subarray(-16));
  let plain;
  try {
    plain = Buffer.concat([
      cipher.update(bytes.subarray(35, -16)),
      cipher.final(),
    ]);
  } catch {
    throw Error("Неверный пароль или файл изменён");
  }
  const obj = JSON.parse(plain.toString("utf8"));
  validateBackup(obj.data);
  return obj;
}
function mergeCloud(local, remote) {
  const result = {
    version: 1,
    favorites: { ...remote.favorites, ...local.favorites },
  };
  for (const field of ["history", "library"]) {
    const out = Object.assign(Object.create(null), local[field]);
    for (const [id, r] of Object.entries(remote[field] || {})) {
      if (!r?.anime?.id) continue;
      const l = out[id],
        newer = Number(r.updated || 0) > Number(l?.updated || 0);
      out[id] = !l || newer ? r : l;
      if (l && field === "history") {
        const episodes = Object.assign(Object.create(null), l.episodes);
        for (const [ep, v] of Object.entries(r.episodes || {})) {
          const old = episodes[ep];
          if (
            !old ||
            Number(v?.updated || r.updated || 0) >
              Number(old.updated || l.updated || 0)
          )
            episodes[ep] = v;
        }
        out[id] = { ...out[id], episodes };
      }
    }
    result[field] = out;
  }
  validateBackup(result);
  return result;
}
function cloud({ dialog, window, store }) {
  let dir = "",
    busy = false;
  const filename = "ANIKAI.anikai";
  function read(file) {
    if (!fs.existsSync(file)) return null;
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 53000000)
      throw Error("Проверьте файл в папке");
    return fs.readFileSync(file);
  }
  return async function session(action, pass) {
    if (busy) throw Error("Дождитесь завершения операции");
    busy = true;
    try {
      if (action === "choose") {
        const r = await dialog.showOpenDialog(window(), {
          properties: ["openDirectory", "createDirectory"],
          title: "Выберите отдельную синхронизируемую папку для этого профиля",
        });
        if (r.canceled) return null;
        dir = fs.realpathSync(r.filePaths[0]);
        return {
          name: path.basename(dir),
          exists: fs.existsSync(path.join(dir, filename)),
        };
      }
      if (!dir || !["push", "pull", "merge"].includes(action))
        throw Error("Выберите папку");
      const file = path.join(dir, filename),
        orig = read(file);
      const incoming = orig ? await unseal(orig, pass) : null;
      if (!incoming && action !== "push")
        throw Error("В этой папке пока нет файла ANIKAI.anikai");
      const summary = incoming
        ? "Копия от " +
          new Date(incoming.time).toLocaleString("ru-RU") +
          ". В медиатеке " +
          Object.keys(incoming.data.library || {}).length +
          " тайтлов. "
        : "";
      const question = {
        push: "Записать зашифрованную копию текущего профиля в папку?",
        pull: "Восстановить профиль из этой копии? Текущие разделы будут заменены.",
        merge:
          "Объединить избранное, историю и медиатеку на этом ПК? При конфликте используется более поздняя запись.",
      };
      const choice = await dialog.showMessageBox(window(), {
        type: "question",
        message: question[action],
        detail:
          summary +
          (action === "push"
            ? "Существующая копия в выбранной папке будет заменена."
            : "Перед изменениями будет создана локальная точка восстановления."),
        buttons: ["Отмена", "Продолжить"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice.response !== 1) return null;
      if (action === "push") {
        const data = await seal(portableBackup(store.load()), pass);
        const tmp = file + "." + crypto.randomUUID() + ".tmp";
        await fs.promises.writeFile(tmp, data, { flag: "wx", mode: 0o600 });
        try {
          const actual = read(file);
          if (orig ? !actual?.equals(orig) : actual !== null)
            throw Error(
              "Файл изменился на другом устройстве. Сначала объедините данные.",
            );
          fs.renameSync(tmp, file);
        } finally {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        }
        return { written: true };
      }
      store.restore(
        action === "merge"
          ? mergeCloud(store.load(), incoming.data)
          : incoming.data,
      );
      return { restored: true };
    } finally {
      busy = false;
    }
  };
}
module.exports = { seal, unseal, mergeCloud, cloud };
