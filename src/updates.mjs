const instructions = {
  offline: "Закройте ANIKAI, включая значок в трее. Запустите установщик и выберите ту же папку установки.",
  setup: "Закройте ANIKAI, включая значок в трее. Запустите мастер Setup и выберите текущую папку приложения.",
  portable: "Закройте ANIKAI, включая значок в трее. Запустите новый Portable EXE. Установка не требуется.",
  folder: "Закройте ANIKAI. Установите новую версию, выберите «Экспорт Portable» в пустую папку и перед первым запуском скопируйте туда прежнюю папку data.",
};
const results = {
  downloaded: "SHA-256 совпадает. Файл сохранён в «Загрузках» и выделен в Проводнике.",
  verified: "SHA-256 совпадает. Выбранный файл соответствует выпуску.",
  mismatch: "Файл не совпадает с выпуском. Не запускайте его. Скачайте файл заново.",
  cancelled: "Операция отменена.",
  missing: "Файл перемещён или удалён. Выберите его для проверки или скачайте заново.",
  "disk-full": "Недостаточно места в папке загрузок. Освободите место и повторите попытку.",
};
const size = bytes => (bytes / 1048576).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " МБ";

export function setupUpdates({ $, api, state, save }, version) {
  const settings = state().settings;
  const repo = $("updateRepo"), auto = $("autoUpdateCheck"), check = $("updateCheck");
  const status = $("updateStatus"), result = $("updateResult"), progress = $("updateProgress");
  let release = null, sequence = 0, busy = false, downloaded = false;
  function showDownloaded(ready) {
    downloaded = ready;
    $("updateDownload").textContent = ready ? "Показать в папке" : "Скачать и проверить";
  }
  repo.value = settings.updateRepo || "";
  auto.checked = !!settings.autoUpdateCheck;
  $("updateVersion").textContent = "ANIKAI " + version;
  function badge(on) {
    $("settingsOpen").classList.toggle("has-update", on);
    $("jumpUpdates").textContent = on ? "Обновления •" : "Обновления";
    $("settingsOpen").title = on ? "Настройки · доступно обновление" : "Настройки";
  }
  function reset() {
    sequence++;
    release = null;
    showDownloaded(false);
    badge(false);
    check.disabled = false;
    check.classList.add("primary");
    $("updateOpen").hidden = $("updatePackage").hidden = status.hidden = result.hidden = true;
    $("updateChannel").textContent = repo.value.trim() || "Официальный канал · GitHub";
  }
  reset();
  repo.oninput = reset;
  repo.onchange = () => {
    settings.updateRepo = repo.value.trim();
    save();
  };
  auto.onchange = () => {
    settings.autoUpdateCheck = auto.checked;
    save();
  };
  async function checkUpdates() {
    if (busy) return;
    reset();
    const seq = sequence;
    status.hidden = false;
    if (!api?.checkUpdates) {
      status.textContent = "Откройте «Все версии», чтобы посмотреть выпуски на GitHub.";
      return;
    }
    check.disabled = true;
    status.textContent = "Проверяем GitHub Releases…";
    try {
      const data = await api.checkUpdates(repo.value.trim());
      if (seq !== sequence) return;
      release = data.available;
      if (!release) {
        status.textContent = "Более новых версий нет.";
        return;
      }
      badge(true);
      $("updateOpen").hidden = false;
      status.textContent = "Доступна версия " + release.version.replace(/^v/, "") + ".";
      if (!release.file || !api.versions) {
        status.textContent += data.official
          ? " Для этой сборки нет файла с проверяемой суммой. Откройте релиз на GitHub."
          : " Перед установкой проверьте источник релиза.";
        return;
      }
      const { name, kind, size: bytes, sha256 } = release.file;
      check.classList.remove("primary");
      $("updatePackage").hidden = false;
      $("updateFile").textContent = name + " · " + size(bytes);
      $("updateSteps").textContent = "Сохраните копию медиатеки и скачайте обновление. " + instructions[kind];
      $("updateHash").textContent = sha256;
    } catch (error) {
      if (seq === sequence)
        status.textContent = error.message?.includes("INVALID_REPOSITORY")
          ? "Укажите репозиторий в формате владелец/проект или очистите поле."
          : "Не удалось проверить обновления. Проверьте подключение или откройте «Все версии».";
    } finally {
      if (seq === sequence) check.disabled = false;
    }
  }
  check.onclick = checkUpdates;
  $("updateOpen").onclick = async () => {
    if (!release) return;
    const seq = sequence;
    try {
      await api.openUpdate(release.url);
    } catch {
      if (seq === sequence) status.textContent = "Не удалось открыть релиз.";
    }
  };
  $("updateBackup").onclick = async () => {
    await $("backupNative").onclick();
    $("updateBackupStatus").textContent = $("settingsStatus").textContent;
    $("settingsStatus").textContent = "";
  };

  async function transfer(action) {
    if (busy || !release?.file) return;
    const downloading = action === "download";
    const controls = [repo, check, $("updateDownload"), $("updateVerify"), $("downloadUpdate")];
    busy = true;
    for (const el of controls) el.disabled = true;
    $("updateCancel").hidden = !downloading;
    progress.hidden = !downloading;
    progress.max = release.file.size;
    progress.value = 0;
    result.hidden = false;
    result.classList.remove("warn");
    result.textContent = downloading ? "Загрузка…" : action === "reveal" ? "Проверяем SHA-256…" : "Выберите файл для проверки SHA-256.";
    const seq = ++sequence;
    const timer = downloading && setInterval(async () => {
      try {
        const info = await api.versions("progress");
        if (seq !== sequence || !info) return;
        progress.value = info.bytes;
        result.textContent = info.verifying ? "Проверяем SHA-256…"
          : "Загружено " + size(info.bytes) + " из " + size(progress.max);
      } catch {}
    }, 500);
    let outcome;
    try {
      outcome = await api.versions(action, release.version);
    } catch {
      outcome = "failed";
    } finally {
      clearInterval(timer);
      sequence++;
      busy = false;
      for (const el of controls) el.disabled = false;
      $("updateCancel").hidden = progress.hidden = true;
    }
    if (action !== "verify") showDownloaded(outcome === "downloaded");
    result.textContent = results[outcome] || (downloading
      ? "Не удалось загрузить файл. Повторите проверку или откройте релиз."
      : "Не удалось прочитать файл. Проверьте доступ и повторите попытку.");
    result.classList.toggle("warn", !["downloaded", "verified", "cancelled"].includes(outcome));
  }
  $("updateDownload").onclick = () => transfer(downloaded ? "reveal" : "download");
  $("updateVerify").onclick = () => transfer("verify");
  $("updateCancel").onclick = () => api.versions("cancel").catch(() => {});
  if (auto.checked) void checkUpdates();
}
