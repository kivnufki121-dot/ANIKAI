const test = require("node:test"),
  assert = require("node:assert/strict"),
  { seal, unseal, mergeCloud } = require("../electron/cloud.cjs");
const secret = "тестовый пароль с пробелами";
test("cloud envelope is authenticated, uses unique salts and refuses wrong passwords", async () => {
  const data = {
    version: 1,
    library: { a: { anime: { id: "a", name: "Private show" } } },
  };
  const bytes = await seal(data, secret);
  assert.equal(bytes.includes("Private show"), false);
  assert.notDeepEqual(await seal(data, secret), bytes);
  assert.deepEqual((await unseal(bytes, secret)).data, data);
  await assert.rejects(unseal(bytes, "пароль для другого профиля"));
  bytes[36] ^= 1;
  await assert.rejects(unseal(bytes, secret));
  await assert.rejects(seal(data, "short"));
});
test("cloud merge preserves local settings, per-episode history and more recent ratings", () => {
  const a = { id: 1, name: "A" },
    row = (updated, episodes) => ({ anime: a, updated, episodes });
  const x = mergeCloud(
    {
      history: { 1: row(2, { 1: { watched: true } }) },
      library: { 1: row(5) },
      settings: { theme: "amoled" },
    },
    {
      history: { 1: row(3, { 2: { watched: true } }) },
      library: { 1: row(1) },
      favorites: { 1: a },
    },
  );
  assert.equal(x.library[1].updated, 5);
  assert.equal(x.history[1].updated, 3);
  assert.equal(x.history[1].episodes[1].watched, true);
  assert.equal(x.history[1].episodes[2].watched, true);
  assert.equal(x.favorites[1].name, "A");
  assert.equal(x.settings, undefined);
});
