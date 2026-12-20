import { createServer } from "node:http";

export function makeServer() {
  return createServer((request, response) => {
    if (request.url === "/health") {
      response.end("ok");
    } else if (request.url === "/api/version") {
      response.end("1");
    } else {
      response.writeHead(404).end();
    }
  });
}
