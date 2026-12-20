import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";

test("reports health", async () => {
  const { makeServer } = await import(process.env.SERVICE_MODULE);
  const server = makeServer().listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
    assert.equal(await response.text(), "ok");
  } finally {
    server.close();
  }
});
