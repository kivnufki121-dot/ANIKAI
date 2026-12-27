// A single build path for the direct installer and packaged Electron application.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const app = path.join(root, "direct-app"),
  dist = path.join(app, "dist");
const pkg = require("../package.json");
fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const f of ["art", "fonts", "audio-test.mkv"])
  fs.cpSync(path.join(root, "public", f), path.join(dist, f), {
    recursive: true,
  });
for (const d of ["electron", "assets", "mobile"])
  fs.cpSync(path.join(root, d), path.join(app, d), { recursive: true });
fs.writeFileSync(
  path.join(dist, "style.css"),
  fs
    .readFileSync(path.join(root, "src", "style.css"), "utf8")
    .replaceAll("/fonts/", "./fonts/"),
);
for (const f of [
  "controller.js",
  ...fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".mjs")),
])
  fs.copyFileSync(path.join(root, "src", f), path.join(dist, f));
fs.copyFileSync(
  path.join(root, "public", "test-video.webm"),
  path.join(dist, "test-video.webm"),
);
fs.cpSync(path.join(root, "public", "hls-test"), path.join(dist, "hls-test"), {
  recursive: true,
});
fs.cpSync(
  path.join(root, "public", "dash-test"),
  path.join(dist, "dash-test"),
  { recursive: true },
);
const head = fs
  .readFileSync(path.join(root, "index.html"), "utf8")
  .split("<body>")[0]
  .replace("</head>", '<link rel="stylesheet" href="./style.css">' +
    '<link rel="modulepreload" href="./boot.mjs">' +
    '<link rel="modulepreload" href="./controller.js"></head>');
const layout = fs.readFileSync(path.join(root, "src", "layout.html"), "utf8");
fs.writeFileSync(
  path.join(dist, "index.html"),
  head +
    '<body><div id="root">' +
    layout +
    '</div><script src="./hls.min.js"></script><script type="module" src="./boot.mjs"></script></body></html>',
);
fs.writeFileSync(
  path.join(dist, "boot.mjs"),
  `import {mountController} from './controller.js';\ntry {window.__anikaiData=await window.anikai?.load()} catch(e){console.warn('Хранилище недоступно',e)}\ntry {mountController()} catch(e){console.error(e);const msg=document.createElement('p');msg.textContent='Ошибка запуска интерфейса ANIKAI. Перезапустите приложение.';document.body.prepend(msg)}\n`,
);
fs.writeFileSync(
  path.join(app, "package.json"),
  JSON.stringify(
    {
      name: pkg.name,
      productName: pkg.build.productName,
      version: pkg.version,
      main: pkg.main,
      private: true,
    },
    null,
    2,
  ),
);
// This offline guest contains only public UI code, never a room description.
fs.writeFileSync(
  path.join(dist, "ANIKAI-Guest.html"),
  require("./build-guest.cjs").standalone(),
);
if (process.argv.includes("--package")) {
  const hls = path.join(root, "node_modules", "hls.js", "dist", "hls.min.js");
  if (!fs.existsSync(hls))
    throw Error(
      "Missing installed HLS.js; run npm install on the build machine.",
    );
  const packaged = path.join(root, "dist");
  fs.rmSync(packaged, { recursive: true, force: true });
  fs.cpSync(dist, packaged, { recursive: true });
  fs.copyFileSync(hls, path.join(packaged, "hls.min.js"));
  const dash = path.join(
    root,
    "node_modules",
    "dashjs",
    "dist",
    "modern",
    "umd",
    "dash.all.min.js",
  );
  if (!fs.existsSync(dash)) throw Error("Missing installed dash.js");
  fs.copyFileSync(dash, path.join(packaged, "dash.all.min.js"));
  fs.copyFileSync(
    path.join(root, "node_modules", "hls.js", "LICENSE"),
    path.join(packaged, "HLS-LICENSE.txt"),
  );
  const license = path.join(root, "node_modules", "dashjs", "LICENSE.md");
  if (fs.existsSync(license))
    fs.copyFileSync(license, path.join(packaged, "DASH-LICENSE.txt"));
  console.log("Packaged assets generated: " + packaged);
} else console.log("Direct assets generated: " + dist);
