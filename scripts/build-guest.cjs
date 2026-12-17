// Bundle the same guest controls for Android and for a local, self-contained HTML file.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const read = (name) =>
  fs.readFileSync(path.join(root, name), "utf8").replaceAll("\r\n", "\n");
function guestAssets() {
  const shell = read("mobile/guest.html");
  const lobby = `<p class="kicker">ПРЯМОЕ ПОДКЛЮЧЕНИЕ</p>
  <h1>Смотреть вдвоём</h1>
  <form id="joinForm">
    <label for="pairInput">1. Вставьте код ведущего</label>
    <input id="pairInput" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="65536" required placeholder="ANI1.…" />
    <button class="primary" id="join">Создать ответ</button>
  </form>
  <div id="answerBox" hidden>
    <label for="answer">2. Отправьте ответ ведущему</label>
    <input id="answer" readonly autocomplete="off" spellcheck="false">
    <button class="primary" id="copyAnswer">Копировать ответ</button>
    <button type="button" id="shareAnswer" hidden>Поделиться ответом</button>
  </div>
  <p id="directStatus" role="status">Ведущий создаёт код в ANIKAI на компьютере. Срок действия — 10 минут.</p>
  <button id="cancel" hidden>Отменить</button>
  <p class="fine">Обменивайтесь кодами только с тем, кому доверяете. Они содержат сетевые адреса. Доступ к камере и микрофону не нужен.</p>`;
  const start = shell.indexOf('<p class="kicker">'),
    end = shell.indexOf("</div>", start);
  const a = shell.indexOf('<button id="retry"'),
    b = shell.indexOf("</label>", a);
  if (start < 0 || end < 0 || a < 0 || b < 0)
    throw Error("Guest template has changed");
  const html = (
    shell.slice(0, start) +
    lobby +
    shell.slice(end, a) +
    shell.slice(b + 8)
  )
    .replace("Приглашение", "По коду")
    .replace("/guest.js", "/direct.js");
  const source = read("src/pair.mjs")
    .split("export function directHost")[0]
    .replace("export function pairTools", "function pairTools");
  const js = '"use strict";\n' + source + "\n" + read("mobile/direct-guest.js");
  return { html, js };
}
function standalone() {
  const { html, js } = guestAssets();
  const script = read("mobile/playback.js") + "\n" + js;
  const css = read("mobile/guest.css");
  const hash = (s) => crypto.createHash("sha256").update(s).digest("base64");
  if (/<\/script/i.test(script)) throw Error("Unexpected script tag");
  const policy = `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(css)}'; img-src data:; media-src blob:; base-uri 'none'; form-action 'none'`;
  return html
    .replace(
      "<head>",
      `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`,
    )
    .replaceAll(
      "/icon.svg",
      "data:image/svg+xml;base64," +
        Buffer.from(read("mobile/icon.svg")).toString("base64"),
    )
    .replace(
      '<link rel="stylesheet" href="/guest.css" />',
      () => "<style>" + css + "</style>",
    )
    .replace(
      /<script src="\/playback.js"><\/script>\s*<script src="\/direct.js"><\/script>/,
      () => "<script>" + script + "</script>",
    );
}
module.exports = { guestAssets, standalone };
if (require.main === module) {
  const dir = process.argv[2] || "dist";
  fs.mkdirSync(dir, { recursive: true });
  if (process.argv.includes("--android")) {
    const { html, js } = guestAssets();
    fs.writeFileSync(path.join(dir, "direct.html"), html);
    fs.writeFileSync(path.join(dir, "direct.js"), js);
  } else fs.writeFileSync(path.join(dir, "ANIKAI-Guest.html"), standalone());
}
