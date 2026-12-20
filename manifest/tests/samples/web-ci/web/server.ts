import { createServer } from "node:http";

export function service() {
  return createServer((req, res) => {
    const routes: Record<string, string> = { "/health": "ok", "/api/version": "v1" };
    const body = routes[req.url ?? ""];
    res.writeHead(body ? 200 : 404).end(body ?? "missing");
  });
}
