import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";

test("returns the API version", async () => {
  const { makeServer } = await import(process.env.SERVICE_MODULE);
  const server = makeServer().listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/version`);
    assert.equal(await response.text(), "1");
  } finally {
    server.close();
  }
});
