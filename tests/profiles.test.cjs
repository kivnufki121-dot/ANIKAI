const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { profiles } = require("../electron/profiles.cjs");
test("profiles keep the default database in place and isolate user data", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ani-p-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = profiles(dir);
  assert.equal(p.dir, dir);
  const id = p.update("create", "Тест").items[1].id;
  assert.throws(() => p.update("create", "тест"));
  assert.throws(() => p.update("select", "../etc"));
  p.update("select", id);
  assert.equal(profiles(dir).dir, path.join(dir, "profiles", id));
  profiles(dir).update("select", "main");
  assert.equal(profiles(dir).dir, dir);
});
test("year boundary, streak and levels use watched seconds", async () => {
  const { calendarSummary } = await import("../src/profiles.mjs"),
    { addWatch } = await import("../src/media-tools.mjs");
  const s = { total: 3598 };
  for (const d of [new Date(2026, 11, 31), new Date(2027, 0, 1)])
    addWatch(s, { id: 5, name: "A" }, "Dub", 1, d);
  assert.equal(s.years[2027].studios.Dub, 1);
  assert.deepEqual(calendarSummary(s, new Date(2027, 0, 2)), {
    xp: 60,
    streak: 2,
    level: 2,
  });
});
