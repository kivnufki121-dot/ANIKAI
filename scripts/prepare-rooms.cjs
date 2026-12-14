const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const { verify, version } = require("../electron/tunnel.cjs");
async function prepare() {
  if (process.platform !== "win32")
    throw Error("Use the Windows x64 build environment.");
  const dest = path.resolve(__dirname, "../assets/cloudflared.exe");
  if (!fs.existsSync(dest)) {
    const tmp = dest + ".tmp";
    try {
      execFileSync("curl.exe", [
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "-fsSL",
        "--retry",
        "3",
        "--max-time",
        "120",
        "https://github.com/cloudflare/cloudflared/releases/download/" +
          version +
          "/cloudflared-windows-amd64.exe",
        "-o",
        tmp,
      ]);
      await verify(tmp);
      fs.renameSync(tmp, dest);
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }
  await verify(dest);
  const info = execFileSync(dest, ["--version"], {
    encoding: "utf8",
    timeout: 10000,
  });
  if (!info.includes(version)) throw Error("Unexpected cloudflared version");
  console.log("Verified internet rooms component", version);
}
prepare().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
