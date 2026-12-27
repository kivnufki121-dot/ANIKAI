const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: flush } = require("node:timers/promises");
const { createSnapshots } = require("../electron/snapshot.cjs");

function fixture(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = Promise.withResolvers(), b = Promise.withResolvers();
  const previews = [];
  const service = createSnapshots(
    { catalog: () => a.promise },
    { catalog: () => b.promise },
    { get: () => null, save() {}, clear() {} },
  );
  const result = service.catalog("all", {}, p => previews.push(p));
  return { a, b, service, previews, result };
}
const first = [{ id: 12, name: "One" }];
const second = { list: [{ id: "libria-4", shikimoriId: 12, providerId: 4, name: "One" }] };

for (const name of ["Shikimori", "AniLiberty"]) {
  test(name + " can lead without changing the final merge", async t => {
    const { a, b, previews, result } = fixture(t);
    if (name === "Shikimori") a.resolve(first);
    else b.resolve(second);
    await flush();
    t.mock.timers.tick(79);
    assert.deepEqual(previews, []);
    t.mock.timers.tick(1);
    assert.deepEqual(previews, [{ name, list: name === "Shikimori" ? first : second.list }]);
    if (name === "Shikimori") b.resolve(second);
    else a.resolve(first);
    const { list } = await result;
    assert.equal(list.length, 1);
    assert.equal(list[0].linkedLibria, 4);
    t.mock.timers.tick(1000);
    assert.equal(previews.length, 1);
  });
}
for (const mode of ["fast", "clear", "empty", "offline"]) {
  test("no intermediate catalog for " + mode, async t => {
    const { a, b, service, previews, result } = fixture(t);
    if (mode === "offline") a.reject(Error("offline"));
    else a.resolve(mode === "empty" ? [] : first);
    await flush();
    if (mode === "clear") service.clear();
    t.mock.timers.tick(mode === "fast" ? 30 : 500);
    b.resolve(second);
    const { errors } = await result;
    assert.equal(errors.length, mode === "offline" ? 1 : 0);
    t.mock.timers.tick(500);
    assert.deepEqual(previews, []);
  });
}
