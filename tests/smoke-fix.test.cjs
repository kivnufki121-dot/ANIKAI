const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { smoke } = require("../electron/smoke.cjs");
async function scenario(t, executeJavaScript, withDash = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anikai-smoke-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (withDash)
    fs.writeFileSync(path.join(dir, "dash.all.min.js"), "/* test fixture */");
  let exit;
  await smoke(
    { webContents: { executeJavaScript } },
    { getPath: () => dir, exit: (n) => (exit = n) },
    { distDir: dir, limits: { ui: 80, storage: 80, media: 80 } },
  );
  return {
    exit,
    report: JSON.parse(fs.readFileSync(path.join(dir, "smoke-result.json"))),
  };
}
test("smoke reports optional media hang without losing essential checks", async (t) => {
  let n = 0;
  const r = await scenario(t, () =>
    ++n <= 2 ? Promise.resolve(true) : new Promise(() => {}),
  );
  assert.equal(r.exit, 0);
  assert.equal(r.report.complete, true);
  assert.equal(r.report.storage, true);
  assert.equal(r.report.decoded, false);
  assert.match(r.report.errors.webm, /deadline/);
  assert.equal(n, 3);
});
test("smoke fails if required SQLite hangs", async (t) => {
  let n = 0;
  const r = await scenario(t, () => (++n === 1 ? true : new Promise(() => {})));
  assert.equal(r.exit, 1);
  assert.equal(r.report.ok, false);
  assert.match(r.report.errors.storage, /deadline/);
  assert.equal(r.report.complete, true);
});
test("smoke skips missing optional DASH and preserves actual media results", async (t) => {
  let n = 0;
  const r = await scenario(t, () =>
    ++n <= 2 ? true : { decoded: true, time: 0.9, levels: 2 },
  );
  assert.equal(r.exit, 0);
  assert.equal(r.report.localHlsDecoded, true);
  assert.equal(r.report.localHlsLevels, 2);
  assert.match(r.report.errors.dash, /Skipped/);
  assert.equal(n, 4);
});

test("smoke runs DASH check when its script is installed", async (t) => {
  let n = 0;
  const r = await scenario(
    t,
    () => (++n <= 2 ? true : { decoded: true, time: 0.9, levels: 2 }),
    true,
  );
  assert.equal(r.exit, 0);
  assert.equal(r.report.dashDecoded, true);
  assert.equal(r.report.dashLevels, 2);
  assert.deepEqual(r.report.errors, {});
  assert.equal(n, 5);
});
