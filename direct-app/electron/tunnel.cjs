// Expose only the internet-room HTTP listener. No caller-supplied program, flags or upstream.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawn } = require("node:child_process"),
  { createHash } = require("node:crypto");
const version = "2026.12.0",
  sha256 = "d0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba";
function readOrigin(line) {
  const url = line.match(
    /(?:^|[\s|])(https:\/\/[a-z0-9][a-z0-9-]{2,62}\.trycloudflare\.com)(?=[\s|]|$)/i,
  );
  return url ? url[1].toLowerCase() : null;
}
async function verify(file) {
  const h = createHash("sha256");
  for await (const buf of fs.createReadStream(file)) h.update(buf);
  if (h.digest("hex") !== sha256)
    throw Error(
      "Модуль интернет-комнат изменён. Восстановите ANIKAI через установщик.",
    );
}
async function openTunnel(port, signal, disconnect) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Недопустимый адрес комнаты");
  const file = path.resolve(__dirname, "../assets/cloudflared.exe");
  if (process.platform !== "win32" || !fs.existsSync(file))
    throw Error(
      "Для интернет-комнат установите полную сборку ANIKAI для Windows x64.",
    );
  await verify(file);
  signal.throwIfAborted();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-quick-"));
  const env = {
    USERPROFILE: temp,
    HOME: temp,
    TEMP: temp,
    TMP: temp,
    APPDATA: temp,
    LOCALAPPDATA: temp,
  };
  for (const [k, v] of Object.entries(process.env))
    if (
      /^(systemroot|windir|systemdrive|programdata|path|pathext|comspec)$/i.test(
        k,
      )
    )
      env[k] = v;
  return new Promise((ok, fail) => {
    let ready = false,
      origin,
      registered = false,
      limited = false,
      timer,
      settled = false;
    const child = spawn(
      file,
      [
        "tunnel",
        "--no-autoupdate",
        "--protocol",
        "http2",
        "--edge-ip-version",
        "4",
        "--metrics",
        "127.0.0.1:0",
        "--url",
        "http://127.0.0.1:" + port,
      ],
      { cwd: temp, windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    const stop = () => {
      if (child.exitCode === null && !child.killed) child.kill();
      finish(Error("Подключение отменено."));
    };
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        fail(error);
        return;
      }
      ready = true;
      ok(origin);
    }
    timer = setTimeout(() => {
      finish(
        Error(
          "Не удалось подключиться к Cloudflare за 45 секунд. Проверьте интернет или попробуйте позже.",
        ),
      );
      stop();
    }, 45000);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    for (const pipe of [child.stderr, child.stdout]) {
      let pending = "";
      pipe.setEncoding("utf8");
      pipe.on("data", (data) => {
        if (settled) return;
        const rows = (pending + data).split(/\r?\n/);
        pending = rows.pop().slice(-1024);
        for (const line of rows) {
          if (
            /provisioning failed with status 429|too many requests/i.test(line)
          )
            limited = true;
          origin = origin || readOrigin(line);
          if (/Registered tunnel connection/i.test(line)) registered = true;
          if (origin && registered) finish();
        }
      });
    }
    child.on("error", () =>
      finish(Error("Не удалось запустить модуль подключения.")),
    );
    child.once("close", () => {
      signal.removeEventListener("abort", stop);
      fs.rm(temp, { recursive: true, force: true }, () => {});
      if (ready && !signal.aborted) disconnect();
      finish(
        Error(
          limited
            ? "Cloudflare временно ограничил создание комнат. Подождите несколько минут и попробуйте снова."
            : "Cloudflare Quick Tunnel недоступен. Проверьте подключение и повторите попытку.",
        ),
      );
    });
  });
}
module.exports = { openTunnel, readOrigin, version, verify, sha256 };
