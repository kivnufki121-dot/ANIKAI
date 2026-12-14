const fs = require("node:fs"),
  path = require("node:path"),
  { execFile } = require("node:child_process"),
  { promisify } = require("node:util"),
  { createHash } = require("node:crypto");
const { parseVersion, compare } = require("./update-check.cjs");
const repo = "kivnufki121-dot/ANIKAI";
const external = "https://github.com/" + repo + "/releases";
async function run(args) {
  const gh = path.join(
    process.env.ProgramFiles || "C:\\Program Files",
    "GitHub CLI",
    "gh.exe",
  );
  if (process.platform !== "win32" || !fs.existsSync(gh))
    throw Error("Установите GitHub CLI либо откройте релизы в браузере");
  const r = await promisify(execFile)(
    gh,
    [...args, "--repo", "github.com/" + repo],
    {
      windowsHide: true,
      timeout: 300000,
      env: {
        ...process.env,
        GH_PROMPT_DISABLED: "1",
        GH_NO_UPDATE_NOTIFIER: "1",
      },
    },
  );
  return r.stdout;
}
function versions(rows, current, beta) {
  return rows
    .filter(
      (r) =>
        !r.isDraft &&
        typeof r.tagName === "string" &&
        /^v\d/.test(r.tagName) &&
        parseVersion(r.tagName) &&
        (beta || (!r.isPrerelease && parseVersion(r.tagName)[3] === 2)),
    )
    .map((r) => r.tagName)
    .sort((a, b) => compare(b, a))
    .map((tag) => ({ tag, change: compare(tag, current) }));
}
async function checksum(file, manifest) {
  const name = path.basename(file);
  const digest = manifest
    .split(/\r?\n/)
    .map((s) => s.match(/^([0-9a-f]{64}) [ *](.+)$/i))
    .find((m) => m?.[2] === name)?.[1];
  if (!digest) throw Error("Нет контрольной суммы");
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== digest.toLowerCase())
    throw Error("Сумма файла не совпадает. Установка отменена.");
}
function releaseManager({ app, dialog, shell, window }) {
  let allowed = [],
    busy = false;
  return async (action, arg) => {
    if (action === "open") return shell.openExternal(external);
    if (action === "list") {
      allowed = versions(
        JSON.parse(
          await run([
            "release",
            "list",
            "--limit",
            "60",
            "--json",
            "tagName,isDraft,isPrerelease",
          ]),
        ),
        app.getVersion(),
        arg === true,
      );
      return allowed;
    }
    if (action !== "get" || busy || !allowed.some((r) => r.tag === arg))
      throw Error("Сначала обновите список");
    busy = true;
    try {
      const name = "ANIKAI-" + arg.slice(1) + "-Offline-Setup-x64.exe";
      const choice = await dialog.showMessageBox(window(), {
        type: "question",
        message: "Скачать " + name + " и проверить SHA-256?",
        detail:
          "Сохраните копию медиатеки перед сменой версии. Установщик не подписан. После проверки файл откроется в Проводнике.",
        buttons: ["Отмена", "Скачать"],
        cancelId: 0,
        defaultId: 0,
      });
      if (choice.response !== 1) return false;
      const dir = fs.mkdtempSync(
          path.join(app.getPath("downloads"), "ANIKAI-"),
        ),
        file = path.join(dir, name);
      try {
        await run([
          "release",
          "download",
          arg,
          "--pattern",
          name,
          "--pattern",
          "SHA256SUMS.txt",
          "--dir",
          dir,
        ]);
        await checksum(
          file,
          fs.readFileSync(path.join(dir, "SHA256SUMS.txt"), "utf8"),
        );
      } catch (e) {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        throw e;
      }
      shell.showItemInFolder(file);
      return true;
    } finally {
      busy = false;
    }
  };
}
module.exports = { releaseManager, versions, checksum };
