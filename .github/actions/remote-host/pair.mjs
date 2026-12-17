// Exchange only encrypted, single-use synthetic room descriptions between CI runners.
import { spawn, spawnSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import artifact from "@actions/artifact";

const role = process.env.ANIKAI_PAIR_ROLE;
const android = process.env.ANIKAI_ANDROID === "yes";
if (!["host", "guest"].includes(role)) throw Error("Invalid test role");
const other = role === "host" ? "guest" : "host";
const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, "pair-"));
const run = process.env.GITHUB_RUN_ID,
  suffix = "-" + process.env.GITHUB_RUN_ATTEMPT;
async function upload(name, data) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, data);
  await artifact.uploadArtifact(name + suffix, [file], dir, {
    retentionDays: 1,
  });
}
async function receive(name) {
  for (let n = 0; n < (android ? 83 : 37); n++) {
    const result = spawnSync(
      "gh",
      ["run", "download", run, "-n", name + suffix, "-D", dir],
      { stdio: "ignore", timeout: 12000 },
    );
    if (result.status === 0) return fs.readFileSync(path.join(dir, name));
    await delay(3500);
  }
  throw Error("No response from the other runner");
}
const pair = generateKeyPairSync("x25519");
await upload(
  role + ".public",
  pair.publicKey.export({ format: "der", type: "spki" }),
);
const peer = createPublicKey({
  key: await receive(other + ".public"),
  format: "der",
  type: "spki",
});
const key = hkdfSync(
  "sha256",
  diffieHellman({ publicKey: peer, privateKey: pair.privateKey }),
  Buffer.from(run + suffix),
  "anikai-test",
  32,
);
function encrypt(text) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  const bytes = Buffer.concat([c.update(text), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), bytes]);
}
function decrypt(data) {
  const d = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  d.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([d.update(data.subarray(28)), d.final()]);
}
const env = {};
for (const [k, v] of Object.entries(process.env)) {
  if (
    /^(path|home|userprofile|temp|tmp|windir|systemroot|systemdrive|programfiles.*|localappdata|appdata|comspec|pathext|programdata|lang|ld_library_path|pythonlocation)$/i.test(
      k,
    )
  )
    env[k] = v;
}
if (role === "guest")
  fs.writeFileSync(
    path.join(dir, "incoming"),
    decrypt(await receive(other + ".signal")),
  );
const args = android && role === "guest"
  ? ["android/direct-device.py", dir]
  : ["tests/direct-room.py", role, dir];
if (android) env.ANIKAI_ANDROID = "yes";
const child = spawn("python", ["-u", ...args], {
  env,
  stdio: ["ignore", "inherit", "inherit"],
});
const result = new Promise((resolve, reject) => {
  child.once("close", resolve);
  child.once("error", reject);
});
try {
  const until = Date.now() + (android ? 140000 : 60000);
  while (
    child.exitCode === null &&
    !fs.existsSync(path.join(dir, "outgoing")) &&
    Date.now() < until
  )
    await delay(400);
  if (!fs.existsSync(path.join(dir, "outgoing")))
    throw Error("The test player did not produce an invitation or answer");
  const code = fs.readFileSync(path.join(dir, "outgoing"));
  await upload(role + ".signal", encrypt(code));
  if (role === "host") {
    fs.writeFileSync(
      path.join(dir, "reply"),
      decrypt(await receive(other + ".signal")),
    );
    fs.renameSync(path.join(dir, "reply"), path.join(dir, "incoming"));
  }
  if ((await result) !== 0) throw Error("Direct test failed");
} finally {
  if (child.exitCode === null) child.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
