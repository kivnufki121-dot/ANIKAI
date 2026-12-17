const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const exe = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(__dirname, "../release/win-unpacked/ANIKAI.exe");
if (process.platform !== "win32" || !fs.existsSync(exe)) {
  console.error("Windows packaged EXE required:", exe);
  process.exit(1);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-check-"));
const report = path.join(dir, "result.json");
const child = spawn(exe, ["--smoke-test", "--disable-gpu"], {
  env: { ...process.env, ANIKAI_SMOKE_REPORT: report },
  stdio: "ignore",
  windowsHide: true,
});
let timedOut = false;
let timer = setTimeout(() => {
  timedOut = true;
  child.kill();
  console.error("Smoke test timed out");
}, 100000);
child.on("error", (e) => {
  clearTimeout(timer);
  console.error(e.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  clearTimeout(timer);
  try {
    const r = JSON.parse(fs.readFileSync(report, "utf8"));
    console.log(JSON.stringify(r));
    if (
      timedOut ||
      code !== 0 ||
      r.ok !== true ||
      r.decoded !== true ||
      r.storage !== true ||
      r.time <= 0.3 ||
      r.localHlsDecoded !== true ||
      r.localHlsLevels < 2 ||
      r.dashDecoded !== true ||
      r.audioTracks !== 2 ||
      !r.audioSwitched ||
      r.dashLevels < 2
    )
      throw Error("Smoke test failed");
    console.log("PASS: packaged EXE, WebM, HLS, DASH, MKV audio and SQLite IPC");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    if (fs.existsSync(report))
      fs.copyFileSync(
        report,
        path.resolve(__dirname, "../release/smoke-report.json"),
      );
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
