import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import artifact from "@actions/artifact";

const temp = process.env.RUNNER_TEMP;
const log = path.join(temp, "room-check.txt");
const message = path.join(temp, "invite.bin");
const env = { ANIKAI_ROOM_RESULT: log, ANIKAI_REMOTE_TEST: temp };
for (const [k, v] of Object.entries(process.env)) {
  if (
    /^(systemroot|windir|systemdrive|programdata|path|pathext|comspec|appdata|localappdata|temp|tmp|userprofile|username|programfiles|computername|allusersprofile|homedrive|homepath)$/i.test(
      k,
    )
  )
    env[k] = v;
}
const proc = spawn(
  path.resolve("node_modules/electron/dist/electron.exe"),
  [
    "tests/stream-smoke.cjs",
    "--smoke-test",
    "--disable-gpu",
    "--test-public-link",
  ],
  { env, stdio: "ignore", windowsHide: true },
);
const result = new Promise((ok, fail) => {
  proc.once("error", fail);
  proc.once("close", ok);
});
try {
  const until = Date.now() + 105000;
  while (
    proc.exitCode === null &&
    !fs.existsSync(message) &&
    Date.now() < until
  )
    await delay(500);
  if (proc.exitCode !== null || !fs.existsSync(message))
    throw Error("Could not start room");
  await artifact.uploadArtifact(
    "room-" + process.env.GITHUB_RUN_ATTEMPT,
    [message],
    temp,
    { retentionDays: 1 },
  );
  if (
    (await result) !== 0 ||
    !/^PASS remote check/m.test(fs.readFileSync(log, "utf8"))
  )
    throw Error("Remote viewer check failed");
} finally {
  if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8"));
  if (proc.exitCode === null) proc.kill();
}
