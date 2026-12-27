const fs = require("node:fs"),
  path = require("node:path"),
  { execFile } = require("node:child_process"),
  { promisify } = require("node:util"),
  { createHash } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { parseVersion, compare, official: repo, packageName, fetchAsset, manifestName } = require("./update-check.cjs");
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
async function verifyFile(file, expected, signal) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { signal })) hash.update(chunk);
  if (hash.digest("hex") !== expected) throw Error("CHECKSUM_MISMATCH");
}
async function checksum(file, manifest) {
  const name = path.basename(file);
  const digest = manifest
    .split(/\r?\n/)
    .map((s) => s.match(/^([0-9a-f]{64}) [ *](.+)$/i))
    .find((m) => m?.[2] === name)?.[1];
  if (!digest) throw Error("Нет контрольной суммы");
  await verifyFile(file, digest.toLowerCase());
}

async function downloadPackage(info, root, job, fetcher) {
  const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(900000)]);
  const dir = await fs.promises.mkdtemp(path.join(root, "ANIKAI-"));
  const file = path.join(dir, info.name), tmp = file + ".part";
  let handle;
  try {
    handle = await fs.promises.open(tmp, "wx");
    const { body } = await fetchAsset(fetcher, info.url, signal);
    async function* bounded() {
      for await (const chunk of body) {
        job.bytes += chunk.byteLength;
        if (job.bytes > info.size) throw Error("CHECKSUM_MISMATCH");
        yield chunk;
      }
    }
    await pipeline(bounded(), handle.createWriteStream(), { signal });
    if (job.bytes !== info.size) throw Error("CHECKSUM_MISMATCH");
    job.verifying = true;
    await verifyFile(tmp, info.sha256, signal);
    signal.throwIfAborted();
    await fs.promises.rename(tmp, file);
    return file;
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
      await fs.promises.unlink(tmp).catch(() => {});
    }
    await fs.promises.rmdir(dir).catch(() => {});
    throw error;
  }
}

function releaseManager({ app, dialog, shell, window, updater, kind = "offline", fetcher = globalThis.fetch }) {
  let allowed = [],
    busy = false, job = null, downloaded = null;
  return async (action, arg) => {
    if (action === "open") return shell.openExternal(external);
    if (action === "progress")
      return job && { bytes: job.bytes, verifying: job.verifying };
    if (action === "cancel") {
      job?.controller.abort();
      return;
    }
    if (action === "download" || action === "verify" || action === "reveal") {
      if (busy) throw Error("UPDATE_BUSY");
      const info = updater.file(arg);
      busy = true;
      job = { controller: new AbortController(), bytes: 0, verifying: action !== "download" };
      try {
        if (action === "reveal") {
          if (info.sha256 !== downloaded?.sha256 || !fs.existsSync(downloaded.file)) return "missing";
          await verifyFile(downloaded.file, info.sha256, job.controller.signal);
          shell.showItemInFolder(downloaded.file);
          return "downloaded";
        }
        if (action === "verify") {
          const choice = await dialog.showOpenDialog(window(), {
            title: "Сверить SHA-256 с " + info.name,
            properties: ["openFile"], filters: [{ name: "ANIKAI", extensions: ["exe"] }],
          });
          if (choice.canceled || !choice.filePaths[0]) return "cancelled";
          const file = choice.filePaths[0];
          const st = await fs.promises.stat(file);
          if (!st.isFile() || st.size !== info.size) return "mismatch";
          await verifyFile(file, info.sha256, job.controller.signal);
          return "verified";
        }
        const file = await downloadPackage(info, app.getPath("downloads"), job, fetcher);
        downloaded = { file, sha256: info.sha256 };
        shell.showItemInFolder(file);
        return "downloaded";
      } catch (error) {
        if (job.controller.signal.aborted) return "cancelled";
        if (error.code === "ENOSPC") return "disk-full";
        if (error.message === "CHECKSUM_MISMATCH") return "mismatch";
        return "failed";
      } finally {
        busy = false;
        job = null;
      }
    }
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
      const name = packageName(arg, kind);
      const manifest = manifestName(kind);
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
          manifest,
          "--dir",
          dir,
        ]);
        await checksum(
          file,
          fs.readFileSync(path.join(dir, manifest), "utf8"),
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
