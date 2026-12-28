const { test } = require("node:test");
const assert = require("node:assert/strict");

test("DASH retries only transient download errors with trustworthy status", async () => {
  const { dashNetworkStatus } = await import("../src/media-tools.mjs");
  const event = (code, status) => ({
    error: { code, data: status === undefined ? {} : { response: { status } } },
  });
  for (const code of [11, 12, 17, 25, 26, 27, 28, 29])
    assert.equal(dashNetworkStatus(event(code, 503)), 503);
  assert.equal(dashNetworkStatus(event(27, 0)), 0);
  assert.equal(dashNetworkStatus(event(27)), undefined);
  assert.equal(dashNetworkStatus(event(27, 403)), 403);
  assert.equal(dashNetworkStatus(event(27, "503")), null);
  assert.equal(dashNetworkStatus(event(20, 503)), null);
  assert.equal(dashNetworkStatus({}), null);
});
